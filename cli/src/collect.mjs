// Recolectores locales y de solo lectura. Cada uno devuelve eventos de uso:
//   { provider, model, ts, input, output, cacheRead, cacheWrite, cacheWrite1h, fast?, cost? }
// con tokens sin solapar (input no incluye cache; output incluye razonamiento).
// Nunca se lee ni se devuelve el texto de los mensajes, rutas de proyecto ni
// ids de sesion: solo numeros, la hora y el nombre del modelo.
import { createReadStream } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import * as zlib from 'node:zlib';

export const PROVIDERS = ['claude', 'codex', 'opencode', 'gemini'];

export function defaultPaths(env = process.env, home = homedir()) {
  return {
    claude: env.CLAUDE_CONFIG_DIR || join(home, '.claude'),
    codex: env.CODEX_HOME || join(home, '.codex'),
    opencode:
      env.OPENCODE_DB_PATH ||
      join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'opencode', 'opencode.db'),
    gemini: env.GEMINI_DIR || join(home, '.gemini')
  };
}

const finite = (value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);

function usageEvent(provider, model, ts, fields) {
  return {
    provider,
    model: typeof model === 'string' && model.trim() ? model.trim() : 'desconocido',
    ts,
    input: finite(fields.input),
    output: finite(fields.output),
    cacheRead: finite(fields.cacheRead),
    cacheWrite: finite(fields.cacheWrite),
    cacheWrite1h: finite(fields.cacheWrite1h),
    ...(fields.fast ? { fast: true } : {}),
    ...(finite(fields.cost) ? { cost: fields.cost } : {})
  };
}

export const eventTokens = (event) =>
  event.input + event.output + event.cacheRead + event.cacheWrite + event.cacheWrite1h;

async function filesUnder(directory, pattern) {
  const files = [];
  async function walk(current) {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile() && pattern.test(entry.name)) files.push(path);
    }
  }
  await walk(directory);
  return files;
}

function readLines(path) {
  const file = createReadStream(path);
  let input = file;
  if (path.endsWith('.zst')) {
    // Node 22.15+ descomprime zstd; en versiones anteriores se omiten.
    if (typeof zlib.createZstdDecompress !== 'function') return [];
    input = file.pipe(zlib.createZstdDecompress());
    file.on('error', (error) => input.destroy(error));
  }
  input.setEncoding('utf8');
  return createInterface({ input, crlfDelay: Infinity });
}

function parseLine(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

// ---------- Claude Code: <claude>/projects/**/*.jsonl ----------
// Una respuesta se repite por cada bloque de contenido y al reanudar sesiones:
// se cuenta una vez por id de mensaje (la copia con mas tokens).
export async function claudeEvents(dir, since) {
  const responses = new Map();
  for (const path of await filesUnder(join(dir, 'projects'), /\.jsonl$/)) {
    try {
      for await (const line of readLines(path)) {
        if (!line.includes('"usage"')) continue;
        const item = parseLine(line);
        const message = item?.message;
        const usage = message?.usage;
        if (item?.type !== 'assistant' || !usage || message.model === '<synthetic>') continue;
        const ts = Date.parse(item.timestamp);
        const id = message.id || item.requestId;
        if (!Number.isFinite(ts) || ts < since || !id) continue;
        const split = usage.cache_creation;
        const write1h = finite(split?.ephemeral_1h_input_tokens);
        const write = split ? finite(split.ephemeral_5m_input_tokens) : finite(usage.cache_creation_input_tokens);
        const event = usageEvent('claude', message.model, ts, {
          input: usage.input_tokens,
          output: usage.output_tokens,
          cacheRead: usage.cache_read_input_tokens,
          cacheWrite: split && !write && !write1h ? usage.cache_creation_input_tokens : write,
          cacheWrite1h: write1h,
          fast: usage.speed === 'fast'
        });
        const previous = responses.get(id);
        if (!previous || eventTokens(event) > eventTokens(previous)) responses.set(id, event);
      }
    } catch {
      // Fichero ilegible o borrado mientras se leia: se omite.
    }
  }
  return [...responses.values()];
}

// ---------- Codex: <codex>/sessions y archived_sessions (.jsonl / .jsonl.zst) ----------
// Las versiones recientes escriben token_usage_record por respuesta; las
// anteriores, eventos token_count con el total acumulado de la sesion, del que
// se toma la diferencia. El modelo sale del ultimo turn_context.
export async function codexEvents(dir, since) {
  const events = [];
  const seen = new Set();
  const paths = [
    ...(await filesUnder(join(dir, 'sessions'), /\.jsonl(\.zst)?$/)),
    ...(await filesUnder(join(dir, 'archived_sessions'), /\.jsonl(\.zst)?$/))
  ];
  const fromUsage = (usage) => {
    const input = finite(usage?.input_tokens);
    const cached = Math.min(finite(usage?.cached_input_tokens), input);
    return { input: input - cached, cacheRead: cached, output: finite(usage?.output_tokens) };
  };
  for (const path of paths) {
    const records = [];
    const legacy = [];
    let model = null;
    let previous = { input_tokens: 0, cached_input_tokens: 0, output_tokens: 0, total_tokens: 0 };
    try {
      for await (const line of readLines(path)) {
        if (!line.includes('token_') && !line.includes('turn_context')) continue;
        const item = parseLine(line);
        if (!item) continue;
        const ts = Date.parse(item.timestamp);
        if (item.type === 'turn_context' && typeof item.payload?.model === 'string') {
          model = item.payload.model;
        } else if (item.type === 'token_usage_record' && item.payload?.usage) {
          const id = item.payload.response_id;
          if (typeof id === 'string') {
            if (seen.has(id)) continue;
            seen.add(id);
          }
          records.push({ ts, model: item.payload.model || model, ...fromUsage(item.payload.usage) });
        } else if (item.type === 'event_msg' && item.payload?.type === 'token_count') {
          const total = item.payload.info?.total_token_usage;
          if (!total || finite(total.total_tokens) <= previous.total_tokens) continue;
          const delta = {};
          for (const key of Object.keys(previous)) delta[key] = Math.max(0, finite(total[key]) - previous[key]);
          for (const key of Object.keys(previous)) previous[key] = Math.max(previous[key], finite(total[key]));
          legacy.push({ ts, model, ...fromUsage(delta) });
        }
      }
    } catch {
      continue;
    }
    for (const record of records.length ? records : legacy) {
      if (!Number.isFinite(record.ts) || record.ts < since) continue;
      const event = usageEvent('codex', record.model, record.ts, record);
      if (eventTokens(event) > 0) events.push(event);
    }
  }
  return events;
}

// ---------- OpenCode: opencode.db (SQLite) ----------
// Solo columnas numericas y el id del modelo; nunca el texto de los mensajes.
// Si OpenCode ya calculo el coste (proveedores de pago por uso) se respeta.
export async function openCodeEvents(dbPath, since) {
  const events = [];
  let database;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    database = new DatabaseSync(dbPath, { readOnly: true });
    const rows = database
      .prepare(
        `SELECT
           json_extract(data, '$.time.created') AS created,
           json_extract(data, '$.modelID') AS model,
           json_extract(data, '$.cost') AS cost,
           COALESCE(json_extract(data, '$.tokens.input'), 0) AS input,
           COALESCE(json_extract(data, '$.tokens.output'), 0)
             + COALESCE(json_extract(data, '$.tokens.reasoning'), 0) AS output,
           COALESCE(json_extract(data, '$.tokens.cache.read'), 0) AS cacheRead,
           COALESCE(json_extract(data, '$.tokens.cache.write'), 0) AS cacheWrite
         FROM session_message
         WHERE type = 'assistant'`
      )
      .all();
    for (const row of rows) {
      const created = finite(row.created);
      const ts = created < 1e12 ? created * 1000 : created;
      if (!ts || ts < since) continue;
      const event = usageEvent('opencode', row.model, ts, row);
      if (eventTokens(event) > 0) events.push(event);
    }
  } catch {
    // Sin OpenCode, sin node:sqlite o con otro esquema: sin datos.
  } finally {
    database?.close();
  }
  return events;
}

// ---------- Gemini CLI: <gemini>/tmp/<proyecto>/chats/session-*.json ----------
// Cada mensaje "gemini" trae tokens { input, output, cached, thoughts, tool, total },
// donde input incluye la parte cacheada.
export async function geminiEvents(dir, since) {
  const events = [];
  const seen = new Set();
  const take = (session, message) => {
    if (message?.type !== 'gemini' || !message.tokens) return;
    const ts = Date.parse(message.timestamp);
    if (!Number.isFinite(ts) || ts < since) return;
    const key = `${session}:${message.id ?? ts}`;
    if (seen.has(key)) return;
    seen.add(key);
    const tokens = message.tokens;
    const input = finite(tokens.input) + finite(tokens.tool);
    const cached = Math.min(finite(tokens.cached), input);
    const event = usageEvent('gemini', message.model, ts, {
      input: input - cached,
      cacheRead: cached,
      output: finite(tokens.output) + finite(tokens.thoughts)
    });
    if (eventTokens(event) > 0) events.push(event);
  };
  for (const path of await filesUnder(join(dir, 'tmp'), /\.jsonl?$/)) {
    if (!/[\\/]chats[\\/]/.test(path)) continue;
    try {
      if (path.endsWith('.jsonl')) {
        let session = path;
        for await (const line of readLines(path)) {
          const item = parseLine(line);
          if (item?.sessionId) session = item.sessionId;
          take(session, item?.type ? item : item?.message);
        }
      } else {
        const record = JSON.parse(await readFile(path, 'utf8'));
        for (const message of record?.messages ?? []) take(record.sessionId ?? path, message);
      }
    } catch {
      // Sesion a medio escribir o con otro formato: se omite.
    }
  }
  return events;
}

export async function collect({ since = 0, providers = PROVIDERS, paths = defaultPaths() } = {}) {
  const readers = {
    claude: () => claudeEvents(paths.claude, since),
    codex: () => codexEvents(paths.codex, since),
    opencode: () => openCodeEvents(paths.opencode, since),
    gemini: () => geminiEvents(paths.gemini, since)
  };
  const lists = await Promise.all(providers.map((provider) => readers[provider]()));
  return lists.flat();
}
