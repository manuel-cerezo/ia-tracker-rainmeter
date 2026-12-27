// Formato de vars.txt, comun a los dos modos del recolector (local y API).
// update.lua lee estas lineas; aqui solo hay numeros, fechas y nombres cortos.
//
// modelo = {
//   quotas:  { claude, codex, opencode: { windows: [{ name, minutes, left, reset }], at, banked? } },
//   days:    30 x { claude, codex, opencode, tintero }      (el ultimo es hoy)
//   totals:  { today, d7, d30, cost30 }                     (cost30 null si no se sabe)
//   devices: [{ name, note, at, limit, today, d7, d30, parts: { claude, codex, opencode, tintero } }]
//   infoUrl, offline, updated
// }
import { readFile, rename, writeFile } from 'node:fs/promises';

export const SERVICES = ['claude', 'codex', 'opencode', 'tintero'];
const PREFIX = { claude: 'Claude', codex: 'Codex', opencode: 'Open' };
const WINDOW_ORDER = { '5 h': 0, Semana: 1, Mes: 2 };

const int = (value) => (Number.isFinite(value) && value > 0 ? Math.round(value) : 0);
const epoch = (ms) => (Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : '');
const clean = (text) => String(text ?? '').replace(/[\r\n=]/g, ' ').trim();

// El nombre de la ventana sale de su duracion: Codex llama "5-hour limit" a una
// ventana de 30 dias.
export function windowName(minutes) {
  if (!Number.isFinite(minutes) || minutes <= 0) return '';
  if (minutes <= 360) return '5 h';
  if (minutes <= 10_080) return 'Semana';
  return 'Mes';
}

export function sortWindows(windows) {
  return [...windows].sort((a, b) => (WINDOW_ORDER[a.name] ?? 9) - (WINDOW_ORDER[b.name] ?? 9)).slice(0, 3);
}

export function formatVars(model) {
  const lines = [];
  for (const [service, prefix] of Object.entries(PREFIX)) {
    const quota = model.quotas?.[service];
    const windows = sortWindows(quota?.windows ?? []);
    for (let index = 0; index < 3; index += 1) {
      const window = windows[index];
      const key = `${prefix}W${index + 1}`;
      lines.push(
        `${key}Name=${window?.name ?? ''}`,
        `${key}Min=${window ? int(window.minutes) : ''}`,
        `${key}Left=${window ? Number(Math.min(1, Math.max(0, window.left)).toFixed(4)) : ''}`,
        `${key}Reset=${window ? epoch(window.reset) : ''}`
      );
    }
    lines.push(`${prefix}QuotaAt=${epoch(quota?.at)}`);
  }
  lines.push(`CodexBanked=${int(model.quotas?.codex?.banked)}`);

  const today = model.days.at(-1) ?? {};
  lines.push(
    `TotalToday=${int(model.totals.today)}`,
    `Total7=${int(model.totals.d7)}`,
    `Total30=${int(model.totals.d30)}`,
    `Cost30=${Number.isFinite(model.totals.cost30) && model.totals.cost30 > 0 ? model.totals.cost30.toFixed(2) : ''}`,
    `TodayParts=${SERVICES.map((service) => int(today[service])).join(',')}`
  );
  // DayNN = claude,codex,opencode,tintero (Day30 es hoy)
  model.days.forEach((day, index) => {
    lines.push(`Day${String(index + 1).padStart(2, '0')}=${SERVICES.map((service) => int(day[service])).join(',')}`);
  });

  lines.push(`DevCount=${model.devices.length}`);
  model.devices.forEach((device, index) => {
    const key = `Dev${index + 1}`;
    lines.push(
      `${key}Name=${clean(device.name)}`,
      `${key}Note=${clean(device.note)}`,
      `${key}At=${epoch(device.at)}`,
      `${key}Limit=${int(device.limit)}`,
      `${key}Today=${int(device.today)}`,
      `${key}W=${int(device.d7)}`,
      `${key}M=${int(device.d30)}`,
      `${key}Parts=${SERVICES.map((service) => int(device.parts?.[service])).join(',')}`
    );
  });

  lines.push(`InfoURL=${clean(model.infoUrl)}`, `Offline=${model.offline ? 1 : 0}`, `Updated=${clean(model.updated)}`);
  return lines.join('\n');
}

// Escritura atomica: Lua nunca lee un fichero a medio escribir.
export async function writeVars(path, text) {
  await writeFile(`${path}.tmp`, text, 'utf8');
  await rename(`${path}.tmp`, path);
}

// Sin conexion: se conservan los ultimos datos y solo se marca Offline=1, para
// que el widget los muestre en gris con la hora de la ultima lectura buena.
export async function markOffline(path) {
  const previous = await readFile(path, 'utf8').catch(() => '');
  const lines = previous.split(/\r?\n/).filter((line) => line && !line.startsWith('Offline='));
  lines.push('Offline=1');
  await writeVars(path, lines.join('\n'));
}

export const hhmm = (date, timeZone) =>
  date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', ...(timeZone ? { timeZone } : {}) });
