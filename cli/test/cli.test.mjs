// Pruebas con datos inventados, escritos en un directorio temporal: nunca se
// leen las sesiones reales de quien ejecuta los tests.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { aggregate, lastDays, streaks } from '../src/aggregate.mjs';
import { claudeEvents, codexEvents, collect, eventTokens, geminiEvents, openCodeEvents } from '../src/collect.mjs';
import { demoEvents } from '../src/demo.mjs';
import { renderHtml } from '../src/html.mjs';
import { estimateCost, findPrice, loadPrices, normalizeModel, normalizeTable } from '../src/pricing.mjs';

const BIN = fileURLToPath(new URL('../bin/ia-tracker.mjs', import.meta.url));
const run = promisify(execFile);
const HOUR = 3_600_000;
const iso = (ms) => new Date(ms).toISOString();
const jsonl = (items) => `${items.map((item) => JSON.stringify(item)).join('\n')}\n`;

let root;
let paths;
const now = Date.now();
const recent = now - 2 * HOUR;

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'ia-tracker-test-'));
  paths = {
    claude: join(root, 'claude'),
    codex: join(root, 'codex'),
    opencode: join(root, 'opencode', 'opencode.db'),
    gemini: join(root, 'gemini')
  };

  // Claude Code: la misma respuesta repetida en dos bloques, una con cache de
  // 1 h, un mensaje sintetico (se ignora) y otro demasiado antiguo.
  const claudeDir = join(paths.claude, 'projects', 'proyecto-de-prueba');
  await mkdir(join(claudeDir, 'subagents'), { recursive: true });
  const assistant = (id, ts, usage, model = 'claude-sonnet-5-5') => ({
    type: 'assistant',
    timestamp: iso(ts),
    requestId: `req_${id}`,
    message: { id, model, usage, content: [{ type: 'text', text: 'texto que no debe leerse' }] }
  });
  await writeFile(
    join(claudeDir, 'sesion.jsonl'),
    jsonl([
      { type: 'user', timestamp: iso(recent), message: { content: 'hola' } },
      assistant('msg_1', recent, { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 1000, cache_creation_input_tokens: 200 }),
      assistant('msg_1', recent, { input_tokens: 10, output_tokens: 50, cache_read_input_tokens: 1000, cache_creation_input_tokens: 200 }),
      assistant('msg_2', recent, {
        input_tokens: 4,
        output_tokens: 6,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 300,
        cache_creation: { ephemeral_5m_input_tokens: 100, ephemeral_1h_input_tokens: 200 }
      }),
      assistant('msg_3', recent, { input_tokens: 999, output_tokens: 999 }, '<synthetic>'),
      assistant('msg_old', now - 400 * 24 * HOUR, { input_tokens: 999, output_tokens: 999 })
    ])
  );
  await writeFile(
    join(claudeDir, 'subagents', 'agente.jsonl'),
    jsonl([assistant('msg_4', recent, { input_tokens: 1, output_tokens: 2 }, 'claude-haiku-5-5')])
  );

  // Codex: formato antiguo (totales acumulados con un duplicado) y formato
  // nuevo (registro por respuesta, repetido en archived_sessions).
  const sessions = join(paths.codex, 'sessions', '2026', '12', '18');
  await mkdir(sessions, { recursive: true });
  await mkdir(join(paths.codex, 'archived_sessions'), { recursive: true });
  const tokenCount = (ts, input, cached, output) => ({
    timestamp: iso(ts),
    type: 'event_msg',
    payload: {
      type: 'token_count',
      info: { total_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output, total_tokens: input + output } }
    }
  });
  await writeFile(
    join(sessions, 'rollout-antiguo.jsonl'),
    jsonl([
      { timestamp: iso(recent), type: 'turn_context', payload: { model: 'gpt-5.6', cwd: 'no-importa' } },
      tokenCount(recent, 1000, 600, 100),
      tokenCount(recent, 1000, 600, 100),
      tokenCount(recent + 1000, 3000, 2000, 300)
    ])
  );
  const record = {
    timestamp: iso(recent),
    type: 'token_usage_record',
    payload: { response_id: 'resp_1', model: 'gpt-5.6-luna', usage: { input_tokens: 500, cached_input_tokens: 100, output_tokens: 50 } }
  };
  await writeFile(join(sessions, 'rollout-nuevo.jsonl'), jsonl([record]));
  await writeFile(join(paths.codex, 'archived_sessions', 'rollout-nuevo.jsonl'), jsonl([record]));

  // OpenCode: SQLite con el mismo esquema que lee el widget.
  await mkdir(join(root, 'opencode'), { recursive: true });
  const { DatabaseSync } = await import('node:sqlite');
  const database = new DatabaseSync(paths.opencode);
  database.exec('CREATE TABLE session_message (id TEXT, type TEXT, data TEXT)');
  const insert = database.prepare('INSERT INTO session_message VALUES (?, ?, ?)');
  insert.run('a', 'assistant', JSON.stringify({
    time: { created: recent },
    modelID: 'glm-4.6',
    tokens: { input: 100, output: 20, reasoning: 5, cache: { read: 300, write: 0 } }
  }));
  insert.run('b', 'assistant', JSON.stringify({
    time: { created: Math.floor(recent / 1000) },
    modelID: 'modelo-de-pago',
    cost: 0.5,
    tokens: { input: 10, output: 10, reasoning: 0, cache: { read: 0, write: 0 } }
  }));
  insert.run('c', 'user', JSON.stringify({ time: { created: recent }, tokens: { input: 999 } }));
  database.close();

  // Gemini CLI: una sesion con un mensaje de usuario y dos respuestas.
  const chats = join(paths.gemini, 'tmp', 'hash-de-proyecto', 'chats');
  await mkdir(chats, { recursive: true });
  await writeFile(
    join(chats, 'session-2026-12-18T10-00-abcd1234.json'),
    JSON.stringify({
      sessionId: 'sesion-1',
      messages: [
        { id: 'u1', timestamp: iso(recent), type: 'user', content: 'hola' },
        { id: 'g1', timestamp: iso(recent), type: 'gemini', model: 'gemini-2.5-pro', tokens: { input: 1000, output: 100, cached: 400, thoughts: 50, tool: 0, total: 1150 } },
        { id: 'g2', timestamp: iso(recent), type: 'gemini', model: 'gemini-2.5-flash', tokens: { input: 10, output: 1, cached: 0, thoughts: 0, tool: 0, total: 11 } }
      ]
    })
  );
});

after(async () => {
  await rm(root, { recursive: true, force: true });
});

const since = now - 30 * 24 * HOUR;

describe('recolectores', () => {
  test('Claude: una vez por mensaje, cache de 1 h aparte y sin sinteticos', async () => {
    const events = await claudeEvents(paths.claude, since);
    assert.equal(events.length, 3);
    const first = events.find((event) => event.output === 50);
    assert.deepEqual(
      [first.input, first.cacheRead, first.cacheWrite, first.cacheWrite1h],
      [10, 1000, 200, 0]
    );
    const split = events.find((event) => event.cacheWrite1h);
    assert.deepEqual([split.cacheWrite, split.cacheWrite1h], [100, 200]);
    assert.ok(events.some((event) => event.model === 'claude-haiku-5-5'), 'lee subagentes');
  });

  test('Codex: diferencias de totales acumulados y registros sin duplicar', async () => {
    const events = await codexEvents(paths.codex, since);
    const legacy = events.filter((event) => event.model === 'gpt-5.6');
    assert.equal(legacy.length, 2);
    assert.equal(legacy.reduce((total, event) => total + event.input, 0), 1000);
    assert.equal(legacy.reduce((total, event) => total + event.cacheRead, 0), 2000);
    assert.equal(legacy.reduce((total, event) => total + event.output, 0), 300);
    const records = events.filter((event) => event.model === 'gpt-5.6-luna');
    assert.equal(records.length, 1);
    assert.deepEqual([records[0].input, records[0].cacheRead, records[0].output], [400, 100, 50]);
  });

  test('OpenCode: solo respuestas, segundos o milisegundos, y coste propio', async () => {
    const events = await openCodeEvents(paths.opencode, since);
    assert.equal(events.length, 2);
    const glm = events.find((event) => event.model === 'glm-4.6');
    assert.deepEqual([glm.input, glm.output, glm.cacheRead], [100, 25, 300]);
    assert.equal(events.find((event) => event.model === 'modelo-de-pago').cost, 0.5);
  });

  test('OpenCode sin base de datos no falla', async () => {
    assert.deepEqual(await openCodeEvents(join(root, 'no-existe.db'), since), []);
  });

  test('Gemini: la entrada cacheada se separa y el razonamiento cuenta como salida', async () => {
    const events = await geminiEvents(paths.gemini, since);
    assert.equal(events.length, 2);
    const pro = events.find((event) => event.model === 'gemini-2.5-pro');
    assert.deepEqual([pro.input, pro.cacheRead, pro.output], [600, 400, 150]);
  });

  test('los eventos no llevan texto, rutas ni ids', async () => {
    const events = await collect({ since, paths });
    const text = JSON.stringify(events);
    for (const secret of ['texto que no debe leerse', 'proyecto-de-prueba', 'no-importa', 'resp_1', 'msg_1', 'sesion-1', root]) {
      assert.ok(!text.includes(secret), `no debe aparecer ${secret}`);
    }
  });
});

describe('precios', () => {
  test('normaliza ids de proveedor, fechas y versiones', () => {
    assert.equal(normalizeModel('anthropic/claude-sonnet-4-5-20250929'), 'claude-sonnet-4-5');
    assert.equal(normalizeModel('us.anthropic.claude-opus-4-1-20250805-v1:0'), 'claude-opus-4-1');
    assert.equal(normalizeModel('claude-opus-4-5@20251101'), 'claude-opus-4-5');
  });

  test('prefijo mas largo, solo tras un guion', async () => {
    const { table } = await loadPrices();
    assert.equal(findPrice('claude-opus-5-5', table).key, 'claude-opus-5-5');
    assert.equal(findPrice('claude-opus-4-1-20250805', table).key, 'claude-opus-4');
    assert.equal(findPrice('gpt-5-codex', table).key, 'gpt-5');
    assert.equal(findPrice('gpt-5.4', table), null);
    assert.equal(findPrice('modelo-inventado', table), null);
  });

  test('coste con cache de 5 min, 1 h y modo rapido', () => {
    const price = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, cacheWrite1h: 8, fast: 2 };
    const usage = { input: 1e6, output: 1e6, cacheRead: 1e6, cacheWrite: 1e6, cacheWrite1h: 1e6 };
    assert.equal(estimateCost(usage, price), 4 + 20 + 0.2 + 5 + 8);
    assert.equal(estimateCost({ ...usage, fast: true }, price), 2 * (4 + 20 + 0.2 + 5 + 8));
    assert.equal(estimateCost(usage, null), null);
  });

  test('acepta el formato de LiteLLM', () => {
    const table = normalizeTable({
      'openai/gpt-x': { input_cost_per_token: 2e-6, output_cost_per_token: 8e-6, cache_read_input_token_cost: 5e-7 },
      sample_spec: { max_tokens: 'n' }
    });
    assert.deepEqual(Object.keys(table), ['gpt-x']);
    assert.equal(table['gpt-x'].input, 2);
    assert.equal(table['gpt-x'].cacheRead, 0.5);
  });
});

describe('agregado', () => {
  const prices = { updated: 'test', table: { 'm-a': { input: 1, output: 1 } } };
  const event = (ts, model = 'm-a') => ({ provider: 'claude', model, ts, input: 1e6, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 });

  test('corta los dias en la zona horaria pedida', () => {
    const ts = Date.parse('2026-03-01T23:30:00Z');
    const days = ['2026-03-01', '2026-03-02'];
    const madrid = aggregate([event(ts)], { days, timeZone: 'Europe/Madrid', prices, providers: ['claude'] });
    const utc = aggregate([event(ts)], { days, timeZone: 'UTC', prices, providers: ['claude'] });
    assert.equal(madrid.days[1].tokens, 1e6);
    assert.equal(utc.days[0].tokens, 1e6);
  });

  test('separa tokens sin precio y calcula rachas', () => {
    const days = ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04'];
    const at = (day) => Date.parse(`${day}T12:00:00Z`);
    const report = aggregate([event(at(days[0])), event(at(days[2]), 'raro'), event(at(days[3]))], {
      days,
      timeZone: 'UTC',
      prices,
      providers: ['claude', 'codex']
    });
    assert.deepEqual(report.providers, ['claude']);
    assert.equal(report.totals.cost, 2);
    assert.equal(report.totals.unpricedTokens, 1e6);
    assert.deepEqual(report.unpricedModels, ['claude/raro']);
    assert.deepEqual(streaks(report), { current: 2, longest: 2, active: 3 });
  });

  test('lastDays termina hoy y respeta el numero de dias', () => {
    const days = lastDays(3, 'UTC', new Date('2026-03-01T10:00:00Z'));
    assert.deepEqual(days, ['2026-02-27', '2026-02-28', '2026-03-01']);
  });
});

describe('salidas', () => {
  test('el HTML escapa el JSON incrustado', async () => {
    const days = lastDays(10, 'UTC');
    const events = demoEvents(days);
    events.push({ ...events[0], model: '</script><b>x</b>' });
    const html = renderHtml(aggregate(events, { days, timeZone: 'UTC', prices: await loadPrices(), providers: ['claude', 'codex', 'opencode', 'gemini'] }));
    assert.equal(html.match(/<\/script>/g).length, 2);
    assert.ok(!html.includes('<b>x</b>'));
  });

  test('CLI de punta a punta con rutas de prueba', async () => {
    const env = {
      ...process.env,
      CLAUDE_CONFIG_DIR: paths.claude,
      CODEX_HOME: paths.codex,
      OPENCODE_DB_PATH: paths.opencode,
      GEMINI_DIR: paths.gemini
    };
    const { stdout } = await run(process.execPath, [BIN, 'json', '--days', '3', '--tz', 'UTC'], { env });
    const report = JSON.parse(stdout);
    assert.equal(report.schema, 'ia-tracker/usage@1');
    assert.deepEqual(report.providers, ['claude', 'codex', 'opencode', 'gemini']);
    const events = await collect({ since, paths });
    assert.equal(report.totals.tokens, events.reduce((total, event) => total + eventTokens(event), 0));
    assert.ok(!stdout.includes(root));

    const out = join(root, 'informe', 'uso.html');
    await run(process.execPath, [BIN, 'html', '--days', '30', '-o', out], { env });
    const summary = await run(process.execPath, [BIN, '--days', '7'], { env });
    assert.match(summary.stdout, /Claude Code/);
  });

  test('CLI rechaza opciones no validas', async () => {
    await assert.rejects(run(process.execPath, [BIN, '--days', '0']), /--days/);
    await assert.rejects(run(process.execPath, [BIN, '--tz', 'Marte/Olympus']), /Zona horaria/);
    await assert.rejects(run(process.execPath, [BIN, '--providers', 'cursor']), /proveedor desconocido/);
  });
});
