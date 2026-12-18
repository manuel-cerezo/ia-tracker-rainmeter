#!/usr/bin/env node
// ia-tracker · tu uso de agentes de IA (Claude Code, Codex, OpenCode, Gemini CLI)
// leido de las sesiones que ya guardan en tu equipo. Nada sale de tu maquina.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { aggregate, assertTimeZone, lastDays, sinceFor, systemTimeZone } from '../src/aggregate.mjs';
import { collect, defaultPaths, PROVIDERS } from '../src/collect.mjs';
import { demoEvents } from '../src/demo.mjs';
import { renderHtml } from '../src/html.mjs';
import { loadPrices } from '../src/pricing.mjs';
import { renderDaily, renderSummary } from '../src/text.mjs';

const HELP = `ia-tracker: tu uso de agentes de IA, leido solo de tu equipo.

Uso:
  ia-tracker [orden] [opciones]

Ordenes:
  summary        Resumen por herramienta y modelo: hoy, 7 dias y el periodo (por defecto)
  daily          Tokens por dia y herramienta
  json           Exporta el uso agregado en JSON (sin rutas, textos ni ids de sesion)
  html           Genera un informe HTML con un mapa de calor diario

Opciones:
  --days N       Dias hacia atras, hoy incluido (30 en summary/daily, 365 en json/html)
  --tz ZONA      Zona horaria para cortar los dias (por defecto la del sistema: ${systemTimeZone()})
  --providers L  Lista separada por comas: ${PROVIDERS.join(',')}
  --prices F     JSON con precios propios (formato de cli/src/prices.json o el de LiteLLM)
  -o, --out F    Fichero de salida (html: ia-tracker.html; json: salida estandar)
  --open         Abre el HTML generado en el navegador
  --demo         Usa datos inventados en lugar de los tuyos (para probar o hacer capturas)
  -h, --help     Esta ayuda

Rutas (variables de entorno): CLAUDE_CONFIG_DIR, CODEX_HOME, OPENCODE_DB_PATH, GEMINI_DIR.`;

function fail(message) {
  console.error(`ia-tracker: ${message}`);
  process.exit(2);
}

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      days: { type: 'string' },
      tz: { type: 'string' },
      providers: { type: 'string' },
      prices: { type: 'string' },
      out: { type: 'string', short: 'o' },
      open: { type: 'boolean' },
      demo: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' }
    }
  });
} catch (error) {
  fail(`${error.message}\n\n${HELP}`);
}
const { values: options, positionals } = parsed;
const command = positionals[0] ?? 'summary';
if (options.help || command === 'help') {
  console.log(HELP);
  process.exit(0);
}
if (!['summary', 'daily', 'json', 'html'].includes(command)) fail(`orden desconocida: ${command}\n\n${HELP}`);

const days = options.days === undefined ? (command === 'json' || command === 'html' ? 365 : 30) : Number(options.days);
if (!Number.isInteger(days) || days < 1 || days > 3660) fail('--days debe ser un entero entre 1 y 3660');
let timeZone;
try {
  const wanted = options.tz ?? process.env.IA_TRACKER_TZ;
  timeZone = assertTimeZone(!wanted || wanted === 'system' ? systemTimeZone() : wanted);
} catch (error) {
  fail(error.message);
}
const providers = options.providers ? options.providers.split(',').map((name) => name.trim().toLowerCase()) : PROVIDERS;
const unknown = providers.filter((name) => !PROVIDERS.includes(name));
if (unknown.length) fail(`proveedor desconocido: ${unknown.join(', ')}`);

const range = lastDays(days, timeZone);
const prices = await loadPrices(options.prices).catch((error) => fail(`no se pudo leer --prices: ${error.message}`));
const events = options.demo
  ? demoEvents(range, { providers })
  : await collect({ since: sinceFor(range[0]), providers, paths: defaultPaths() });
const report = aggregate(events, { days: range, timeZone, prices, providers });

if (command === 'summary') console.log(renderSummary(report));
else if (command === 'daily') console.log(renderDaily(report));
else if (command === 'json') {
  const text = `${JSON.stringify(report, null, 2)}\n`;
  if (options.out) {
    await writeFile(options.out, text, 'utf8');
    console.error(`JSON escrito en ${resolve(options.out)}`);
  } else {
    process.stdout.write(text);
  }
} else {
  const out = resolve(options.out ?? 'ia-tracker.html');
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, renderHtml(report, { title: options.demo ? 'Uso de IA (datos de ejemplo)' : 'Uso de IA' }), 'utf8');
  console.log(`Informe escrito en ${out}`);
  if (options.open) {
    const [program, args] =
      process.platform === 'win32' ? ['explorer.exe', [out]] : process.platform === 'darwin' ? ['open', [out]] : ['xdg-open', [out]];
    spawn(program, args, { detached: true, stdio: 'ignore' }).unref();
  }
}
