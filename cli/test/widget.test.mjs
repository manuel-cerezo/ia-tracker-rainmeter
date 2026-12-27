// Pruebas del recolector del widget (vars.txt) con datos inventados: equipos,
// cuotas y fechas de ejemplo, nunca los de quien ejecuta los tests.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { fromApi, lastDays, parseDevices, run as runApi } from '../../IA-Tracker/@Resources/ia-usage-api.mjs';
import { formatVars, markOffline, windowName } from '../../IA-Tracker/@Resources/vars-format.mjs';

const COLLECTOR = fileURLToPath(new URL('../../IA-Tracker/@Resources/ia-usage.mjs', import.meta.url));
const exec = promisify(execFile);
const vars = (text) => Object.fromEntries(text.split(/\r?\n/).filter(Boolean).map((line) => line.split(/=(.*)/s).slice(0, 2)));

const NOW = new Date('2030-03-10T12:00:00Z');
const TZ = 'Europe/Madrid';
const day = (offset) => lastDays(30, TZ, NOW).at(-1 - offset);
const at = (minutesAgo) => new Date(NOW.getTime() - minutesAgo * 60_000).toISOString();

const fixture = {
  claude: {
    data: {
      days: [
        { date: day(0), totalTokens: 1000, estimatedCostUsd: 1.5 },
        { date: day(3), totalTokens: 500, estimatedCostUsd: 0.5 },
        { date: day(40), totalTokens: 9999, estimatedCostUsd: 99 }
      ],
      quota: {
        windows: [
          { label: 'Weekly', usedPercent: 25, windowMinutes: 10_080, resetsAt: '2030-03-12T00:00:00Z' },
          { label: '5-hour', usedPercent: 60, windowMinutes: 300, resetsAt: '2030-03-10T14:00:00Z' }
        ],
        updatedAt: at(5)
      }
    }
  },
  codex: {
    data: {
      days: [{ date: day(10), totalTokens: 2000, estimatedCostUsd: 3 }],
      // Ventana mal etiquetada: dice 5 horas pero dura 30 dias.
      quota: { windows: [{ label: '5-hour limit', usedPercent: 10, windowMinutes: 43_200 }], banked: 2, updatedAt: at(5) }
    }
  },
  opencode: { data: { days: [{ date: day(0), totalTokens: 300 }] } },
  tintero: { data: { days: [{ date: day(1), totalTokens: 40, estimatedCostUsd: 0.25 }] } },
  devices: [
    {
      collectorId: 'pc-1',
      claude: { data: { days: [{ date: day(0), totalTokens: 1000 }], generatedAt: at(10) } },
      opencode: { data: { days: [{ date: day(0), totalTokens: 300 }], generatedAt: at(2) } }
    },
    {
      collectorId: 'portatil',
      codex: { data: { days: [{ date: day(10), totalTokens: 2000 }], generatedAt: at(600) } }
    },
    {
      collectorId: 'servidor',
      tintero: { data: { days: [{ date: day(1), totalTokens: 40 }], generatedAt: at(20) } }
    }
  ]
};

describe('widget: nombres de ventana', () => {
  test('salen de la duracion, no de la etiqueta', () => {
    assert.equal(windowName(300), '5 h');
    assert.equal(windowName(10_080), 'Semana');
    assert.equal(windowName(43_200), 'Mes');
    assert.equal(windowName(undefined), '');
    assert.equal(windowName(0), '');
  });
});

describe('widget: equipos', () => {
  test('parseDevices lee id|Nombre|nota|minutos', () => {
    assert.deepEqual(parseDevices('pc-1|Sobremesa|este PC|180; portatil|Portatil||; servidor||siempre|45'), [
      { id: 'pc-1', name: 'Sobremesa', note: 'este PC', limit: 180 },
      { id: 'portatil', name: 'Portatil', note: '', limit: 180 },
      { id: 'servidor', name: 'servidor', note: 'siempre', limit: 45 }
    ]);
    assert.deepEqual(parseDevices(''), []);
    assert.deepEqual(parseDevices(undefined), []);
  });
});

describe('widget: modo API', () => {
  const devices = parseDevices('pc-1|Sobremesa|este PC|180; portatil|Portatil||180; servidor|Servidor||45; falta|Falta||60');
  const model = fromApi(fixture, { now: NOW, timeZone: TZ, devices, infoUrl: 'https://ejemplo.com/uso' });
  const out = vars(formatVars(model));

  test('suma totales y coste de los ultimos 30 dias', () => {
    assert.equal(out.TotalToday, '1300');
    assert.equal(out.Total7, '1840');
    assert.equal(out.Total30, '3840');
    assert.equal(out.Cost30, '5.25');
    assert.equal(out.TodayParts, '1000,0,300,0');
    assert.equal(out.Day30, '1000,0,300,0');
    assert.equal(out.Day29, '0,0,0,40');
    assert.equal(out.Day20, '0,2000,0,0');
  });

  test('ordena las ventanas y nombra la de Codex por su duracion', () => {
    assert.equal(out.ClaudeW1Name, '5 h');
    assert.equal(out.ClaudeW1Left, '0.4');
    assert.equal(out.ClaudeW1Reset, String(Date.parse('2030-03-10T14:00:00Z') / 1000));
    assert.equal(out.ClaudeW2Name, 'Semana');
    assert.equal(out.ClaudeW2Left, '0.75');
    assert.equal(out.ClaudeW3Name, '');
    assert.equal(out.CodexW1Name, 'Mes');
    assert.equal(out.CodexW1Left, '0.9');
    assert.equal(out.CodexBanked, '2');
    assert.equal(out.OpenW1Name, '');
  });

  test('cada equipo lleva su ultimo dato, su limite y su reparto', () => {
    assert.equal(out.DevCount, '4');
    assert.equal(out.Dev1Name, 'Sobremesa');
    assert.equal(out.Dev1Note, 'este PC');
    assert.equal(out.Dev1At, String(Date.parse(at(2)) / 1000));
    assert.equal(out.Dev1Today, '1300');
    assert.equal(out.Dev1Parts, '1000,0,300,0');
    assert.equal(out.Dev2At, String(Date.parse(at(600)) / 1000));
    assert.equal(out.Dev2Today, '0');
    assert.equal(out.Dev2M, '2000');
    assert.equal(out.Dev3Limit, '45');
    assert.equal(out.Dev3W, '40');
    assert.equal(out.Dev4Name, 'Falta');
    assert.equal(out.Dev4At, '');
    assert.equal(out.InfoURL, 'https://ejemplo.com/uso');
    assert.equal(out.Offline, '0');
  });

  test('sin lista de equipos se muestran todos los de la API', () => {
    const plain = vars(formatVars(fromApi(fixture, { now: NOW, timeZone: TZ })));
    assert.equal(plain.DevCount, '3');
    assert.equal(plain.Dev3Name, 'servidor');
    assert.equal(plain.Dev3Limit, '180');
  });

  test('sin coste conocido Cost30 queda vacio', () => {
    const noCost = vars(formatVars(fromApi({ claude: { data: { days: [{ date: day(0), totalTokens: 5 }] } } }, { now: NOW, timeZone: TZ })));
    assert.equal(noCost.Cost30, '');
    assert.equal(noCost.DevCount, '0');
  });
});

describe('widget: sin conexion', () => {
  let dir;
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), 'ia-tracker-widget-'));
  });
  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test('markOffline conserva los datos y solo marca Offline=1', async () => {
    const file = join(dir, 'vars.txt');
    await writeFile(file, 'Total30=42\nOffline=0\nUpdated=10:00');
    await markOffline(file);
    const out = vars(await readFile(file, 'utf8'));
    assert.equal(out.Total30, '42');
    assert.equal(out.Updated, '10:00');
    assert.equal(out.Offline, '1');
  });

  test('si la API no responde se quedan los ultimos datos', async () => {
    const file = join(dir, 'vars-api.txt');
    await writeFile(file, 'Total30=7\nOffline=0');
    // Puerto 9 (discard): en local no escucha nadie y la conexion se rechaza al momento.
    await runApi({ url: 'http://127.0.0.1:9/', out: file, timeZone: TZ, devices: [] });
    const out = vars(await readFile(file, 'utf8'));
    assert.equal(out.Total30, '7');
    assert.equal(out.Offline, '1');
  });

  test('modo local: sin sesiones escribe ceros y un solo equipo', async () => {
    const file = join(dir, 'vars-local.txt');
    const env = {
      ...process.env,
      IA_TRACKER_VARS: file,
      IA_TRACKER_API_URL: '',
      IA_TRACKER_DEVICE_NAME: 'Mi PC',
      CLAUDE_CONFIG_DIR: join(dir, 'claude'),
      CODEX_HOME: join(dir, 'codex'),
      OPENCODE_DB_PATH: join(dir, 'opencode.db'),
      OPENCODE_PASSWORD: '',
      OPENCODE_PASSWORD_FILE: ''
    };
    await exec(process.execPath, [COLLECTOR], { env });
    const out = vars(await readFile(file, 'utf8'));
    assert.equal(out.Total30, '0');
    assert.equal(out.Cost30, '');
    assert.equal(out.DevCount, '1');
    assert.equal(out.Dev1Name, 'Mi PC');
    assert.equal(out.Dev1Limit, '0');
    assert.equal(out.Offline, '0');
    assert.ok(out.Day01 && out.Day30);
  });
});
