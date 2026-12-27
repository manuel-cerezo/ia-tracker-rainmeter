// IA-Tracker · recolector local
// Lee las cuotas en vivo de Claude, Codex y OpenCode Go y los tokens de los
// ultimos 30 dias, y los deja en vars.txt para que update.lua los pinte.
//
// Todo se lee en tu propio equipo y en modo solo lectura: las credenciales que
// ya guardan Claude Code y Codex nunca se modifican, se registran ni salen de
// este proceso salvo hacia la API oficial de cada proveedor.
import { execFile } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import * as zlib from 'node:zlib';
import { formatVars, hhmm, windowName, writeVars } from './vars-format.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

// Configuracion opcional en @Resources/.env (ver .env.example).
try {
  process.loadEnvFile?.(join(HERE, '.env'));
} catch (error) {
  if (error?.code !== 'ENOENT') throw error;
}

const HOME = homedir();
const OUT = process.env.IA_TRACKER_VARS || join(HERE, 'vars.txt');
const CLAUDE_HOME = process.env.CLAUDE_CONFIG_DIR || join(HOME, '.claude');
const CODEX_HOME = process.env.CODEX_HOME || join(HOME, '.codex');
const OPENCODE_DB =
  process.env.OPENCODE_DB_PATH ||
  join(process.env.XDG_DATA_HOME || join(HOME, '.local', 'share'), 'opencode', 'opencode.db');
const execute = promisify(execFile);

// ---------- utilidades ----------
const finite = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0);
const clamp01 = (value) => Math.min(1, Math.max(0, value));
// Zona horaria con la que se cortan los dias. IA_TRACKER_TZ=system usa la del equipo.
// Una zona no valida no rompe el widget: se vuelve a Europe/Madrid.
const dayFormatFor = (timeZone) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
let dayFormat;
try {
  const wanted = process.env.IA_TRACKER_TZ?.trim();
  dayFormat = dayFormatFor(
    wanted === 'system' ? Intl.DateTimeFormat().resolvedOptions().timeZone : wanted || 'Europe/Madrid'
  );
} catch {
  dayFormat = dayFormatFor('Europe/Madrid');
}
const TIME_ZONE = dayFormat.resolvedOptions().timeZone;

// Modo API: si .env trae IA_TRACKER_API_URL, los datos salen de esa web (que
// puede reunir varios equipos) en lugar de las sesiones de este.
if (process.env.IA_TRACKER_API_URL) {
  const { parseDevices, run } = await import('./ia-usage-api.mjs');
  await run({
    url: process.env.IA_TRACKER_API_URL,
    out: OUT,
    timeZone: TIME_ZONE,
    devices: parseDevices(process.env.IA_TRACKER_DEVICES),
    infoUrl: process.env.IA_TRACKER_INFO_URL || ''
  });
  process.exit(0);
}
const dayKey = (date) => {
  const parts = dayFormat.formatToParts(date);
  return ['year', 'month', 'day'].map((type) => parts.find((part) => part.type === type).value).join('-');
};

function lastDays(count, now = new Date()) {
  const days = [];
  const today = dayKey(now);
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(`${today}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() - offset);
    days.push(date.toISOString().slice(0, 10));
  }
  return days;
}

async function getJson(url, headers) {
  const response = await fetch(url, {
    headers: { accept: 'application/json', ...headers },
    redirect: 'error',
    signal: AbortSignal.timeout(8_000)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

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

// ---------- cuotas en vivo ----------
// Ventana { left: fraccion libre 0-1, reset: epoch en segundos }.
const quotaWindow = (usedPercent, resetSeconds) => ({
  left: Number(clamp01(1 - finite(usedPercent) / 100).toFixed(4)),
  reset: resetSeconds > 0 ? Math.floor(resetSeconds) : ''
});

// Claude: el mismo medidor que muestra /usage en Claude Code. Endpoint interno
// de Anthropic: puede cambiar sin aviso. Requiere haber iniciado sesion con
// `claude` (login con suscripcion, no una API key).
async function claudeQuota() {
  try {
    const credentials = JSON.parse(await readFile(join(CLAUDE_HOME, '.credentials.json'), 'utf8'));
    const token = credentials?.claudeAiOauth?.accessToken;
    if (!token) return null;
    const usage = await getJson('https://api.anthropic.com/api/oauth/usage', {
      authorization: `Bearer ${token}`,
      'anthropic-beta': 'oauth-2025-04-20'
    });
    const read = (value) =>
      value && typeof value.utilization === 'number'
        ? quotaWindow(value.utilization, value.resets_at ? Date.parse(value.resets_at) / 1000 : 0)
        : null;
    return { five: read(usage.five_hour), week: read(usage.seven_day) };
  } catch {
    return null;
  }
}

// Codex: el endpoint que consulta el propio Codex CLI, con su token de auth.json.
async function codexQuota() {
  try {
    const auth = JSON.parse(await readFile(join(CODEX_HOME, 'auth.json'), 'utf8'));
    const token = auth?.tokens?.access_token;
    if (!token) return null;
    const usage = await getJson('https://chatgpt.com/backend-api/codex/usage', {
      authorization: `Bearer ${token}`,
      'user-agent': 'codex_cli_rs'
    });
    // limit_window_seconds dice la duracion real de la ventana (no siempre es 5 h).
    const read = (value) =>
      value ? { ...quotaWindow(value.used_percent, finite(value.reset_at)), minutes: finite(value.limit_window_seconds) / 60 } : null;
    const banked = usage?.rate_limit_reset_credits?.available_count;
    return {
      five: read(usage?.rate_limit?.primary_window),
      week: read(usage?.rate_limit?.secondary_window),
      banked: Number.isInteger(banked) && banked >= 0 ? banked : 0
    };
  } catch {
    return null;
  }
}

// OpenCode Go: la app de OpenCode levanta un servidor local en un puerto que
// cambia en cada arranque. Se buscan los puertos de opencode.exe y se prueba
// /api/experimental/usage/limits con la contrasena de ese servidor.
async function openCodePorts() {
  try {
    const { stdout: tasks } = await execute('tasklist', ['/FI', 'IMAGENAME eq opencode.exe', '/FO', 'CSV', '/NH'], {
      timeout: 5_000,
      windowsHide: true
    });
    const pids = new Set(
      tasks
        .split(/\r?\n/)
        .map((line) => Number.parseInt(line.split('","')[1]?.replace(/"/g, '') ?? '', 10))
        .filter((pid) => pid > 0)
    );
    if (!pids.size) return [];
    const { stdout: sockets } = await execute('netstat', ['-ano'], { timeout: 5_000, windowsHide: true });
    const ports = [];
    for (const line of sockets.split(/\r?\n/)) {
      const columns = line.trim().split(/\s+/);
      if (columns[3] !== 'LISTENING' || !pids.has(Number.parseInt(columns[4], 10))) continue;
      const match = /^127\.0\.0\.1:(\d+)$/.exec(columns[1]);
      if (match) ports.push(Number(match[1]));
    }
    return [...new Set(ports)].slice(0, 5);
  } catch {
    return [];
  }
}

async function openCodeQuota() {
  let password = process.env.OPENCODE_PASSWORD?.trim() || '';
  if (!password && process.env.OPENCODE_PASSWORD_FILE) {
    password = (await readFile(process.env.OPENCODE_PASSWORD_FILE, 'utf8').catch(() => '')).trim();
  }
  if (!password) return null;
  const authorization = `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`;
  for (const port of await openCodePorts()) {
    try {
      const body = await getJson(`http://127.0.0.1:${port}/api/experimental/usage/limits`, { authorization });
      const go = body?.data?.go;
      if (!go) continue;
      // Aqui los resets llegan en milisegundos.
      const read = (value) => (value ? quotaWindow(value.percent, finite(value.resetsAt) / 1000) : null);
      return { roll: read(go.rolling), week: read(go.weekly), month: read(go.monthly) };
    } catch {
      // Siguiente puerto candidato.
    }
  }
  return null;
}

// ---------- tokens por dia ----------
// Claude Code: ~/.claude/projects/**/*.jsonl. Una respuesta se repite por cada
// bloque de contenido y en las reanudaciones: se cuenta una vez por id.
async function claudeTokens(since) {
  const responses = new Map();
  for (const path of await filesUnder(join(CLAUDE_HOME, 'projects'), /\.jsonl$/)) {
    for await (const line of readLines(path)) {
      if (!line.includes('"usage"')) continue;
      const item = parseLine(line);
      const usage = item?.message?.usage;
      if (item?.type !== 'assistant' || !usage || item.message.model === '<synthetic>') continue;
      const timestamp = Date.parse(item.timestamp);
      const id = item.message.id || item.requestId;
      if (!Number.isFinite(timestamp) || timestamp < since || !id) continue;
      const total =
        finite(usage.input_tokens) +
        finite(usage.cache_read_input_tokens) +
        finite(usage.cache_creation_input_tokens) +
        finite(usage.output_tokens);
      const previous = responses.get(id);
      if (!previous || total > previous.total) responses.set(id, { timestamp, total });
    }
  }
  const days = {};
  for (const { timestamp, total } of responses.values()) {
    const day = dayKey(new Date(timestamp));
    days[day] = (days[day] ?? 0) + total;
  }
  return days;
}

// Codex: ~/.codex/sessions y archived_sessions (.jsonl o .jsonl.zst). Las
// versiones recientes escriben token_usage_record por respuesta; las antiguas
// solo token_count con el total acumulado de la sesion, del que se usa el delta.
async function codexTokens(since) {
  const days = {};
  const seen = new Set();
  const add = (timestamp, tokens) => {
    if (!Number.isFinite(timestamp) || timestamp < since || tokens <= 0) return;
    const day = dayKey(new Date(timestamp));
    days[day] = (days[day] ?? 0) + tokens;
  };
  const paths = [
    ...(await filesUnder(join(CODEX_HOME, 'sessions'), /\.jsonl(\.zst)?$/)),
    ...(await filesUnder(join(CODEX_HOME, 'archived_sessions'), /\.jsonl(\.zst)?$/))
  ];
  for (const path of paths) {
    const legacy = [];
    let hasRecords = false;
    let previousTotal = 0;
    try {
      for await (const line of readLines(path)) {
        if (!line.includes('token_')) continue;
        const item = parseLine(line);
        if (item?.type === 'token_usage_record' && item.payload?.usage) {
          hasRecords = true;
          const id = item.payload.response_id;
          if (typeof id === 'string') {
            if (seen.has(id)) continue;
            seen.add(id);
          }
          const usage = item.payload.usage;
          add(Date.parse(item.timestamp), finite(usage.total_tokens) || finite(usage.input_tokens) + finite(usage.output_tokens));
        } else if (item?.type === 'event_msg' && item.payload?.type === 'token_count') {
          const total = finite(item.payload.info?.total_token_usage?.total_tokens);
          if (total > previousTotal) legacy.push([Date.parse(item.timestamp), total - previousTotal]);
          previousTotal = Math.max(previousTotal, total);
        }
      }
    } catch {
      continue;
    }
    if (!hasRecords) for (const [timestamp, tokens] of legacy) add(timestamp, tokens);
  }
  return days;
}

// OpenCode: solo columnas numericas de opencode.db (nunca texto de mensajes).
// node:sqlite se importa aqui para que el resto funcione en Node sin SQLite.
async function openCodeTokens(since) {
  const days = {};
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const database = new DatabaseSync(OPENCODE_DB, { readOnly: true });
    try {
      const rows = database
        .prepare(
          `SELECT
             json_extract(data, '$.time.created') AS createdAt,
             COALESCE(json_extract(data, '$.tokens.input'), 0)
               + COALESCE(json_extract(data, '$.tokens.output'), 0)
               + COALESCE(json_extract(data, '$.tokens.reasoning'), 0)
               + COALESCE(json_extract(data, '$.tokens.cache.read'), 0)
               + COALESCE(json_extract(data, '$.tokens.cache.write'), 0) AS tokens
           FROM session_message
           WHERE type = 'assistant'`
        )
        .all();
      for (const { createdAt, tokens } of rows) {
        const created = finite(createdAt);
        const timestamp = created < 1e12 ? created * 1000 : created;
        if (!timestamp || timestamp < since) continue;
        const day = dayKey(new Date(timestamp));
        days[day] = (days[day] ?? 0) + finite(tokens);
      }
    } finally {
      database.close();
    }
  } catch {
    // Sin OpenCode instalado, o con otro esquema: la tarjeta muestra 0.
  }
  return days;
}

// ---------- escribir vars.txt ----------
const now = new Date();
const days30 = lastDays(30, now);
const today = days30.at(-1);
const days7 = days30.slice(-7);
const since = Date.parse(`${days30[0]}T00:00:00Z`) - 86_400_000;

const [claudeLimits, codexLimits, openLimits, claude, codex, opencode] = await Promise.all([
  claudeQuota(),
  codexQuota(),
  openCodeQuota(),
  claudeTokens(since),
  codexTokens(since),
  openCodeTokens(since)
]);

const sum = (source, keys) => Math.round(keys.reduce((total, key) => total + (source[key] ?? 0), 0));

// Ventanas de cuota en el formato comun: { name, minutes, left, reset (ms) }.
function windowsOf(limits, defaults) {
  if (!limits) return null;
  const windows = [];
  for (const [key, fallbackMinutes] of Object.entries(defaults)) {
    const value = limits[key];
    if (!value) continue;
    const minutes = value.minutes || fallbackMinutes;
    windows.push({ name: windowName(minutes), minutes, left: value.left, reset: value.reset ? value.reset * 1000 : NaN });
  }
  return { windows, at: now.getTime(), banked: limits.banked ?? 0 };
}

const daySeries = days30.map((day) => ({
  claude: sum(claude, [day]),
  codex: sum(codex, [day]),
  opencode: sum(opencode, [day]),
  tintero: 0
}));
const total = (keys) => sum(claude, keys) + sum(codex, keys) + sum(opencode, keys);

const text = formatVars({
  quotas: {
    claude: windowsOf(claudeLimits, { five: 300, week: 10_080 }),
    codex: windowsOf(codexLimits, { five: 300, week: 10_080 }),
    opencode: windowsOf(openLimits, { roll: 300, week: 10_080, month: 43_200 })
  },
  days: daySeries,
  totals: { today: total([today]), d7: total(days7), d30: total(days30), cost30: null },
  // En modo local solo hay un equipo, siempre al dia (Limit=0: nunca "apagado").
  devices: [
    {
      name: process.env.IA_TRACKER_DEVICE_NAME || 'Este equipo',
      note: '',
      at: now.getTime(),
      limit: 0,
      today: total([today]),
      d7: total(days7),
      d30: total(days30),
      parts: { claude: sum(claude, days30), codex: sum(codex, days30), opencode: sum(opencode, days30), tintero: 0 }
    }
  ],
  infoUrl: process.env.IA_TRACKER_INFO_URL || '',
  offline: false,
  updated: hhmm(now, TIME_ZONE)
});

await writeVars(OUT, text);
console.log(text);
