// IA-Tracker · modo API
// En lugar de leer las sesiones de este equipo, lee un resumen JSON publicado
// por tu propia web (por ejemplo, un Worker que reune varios equipos) y lo
// convierte en vars.txt. Se activa poniendo IA_TRACKER_API_URL en .env.
//
// Formato esperado (solo se leen estos campos):
//   { claude|codex|opencode|tintero: { data: { days: [{ date, totalTokens, estimatedCostUsd }],
//                                              quota: { windows: [{ usedPercent, windowMinutes, resetsAt }],
//                                                       banked, updatedAt } } },
//     devices: [{ collectorId, claude|codex|...: { data: { days, generatedAt } } }] }
import { SERVICES, formatVars, hhmm, markOffline, windowName, writeVars } from './vars-format.mjs';

const DEFAULT_LIMIT = 180;

// "id|Nombre|nota|minutos; id2|Nombre2||45" -> [{ id, name, note, limit }]
export function parseDevices(text) {
  return String(text ?? '')
    .split(';')
    .map((entry) => entry.split('|').map((part) => part.trim()))
    .filter(([id]) => id)
    .map(([id, name, note, limit]) => ({
      id,
      name: name || id,
      note: note || '',
      limit: Number.parseInt(limit, 10) > 0 ? Number.parseInt(limit, 10) : DEFAULT_LIMIT
    }));
}

export function lastDays(count, timeZone, now) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(`${today}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + index + 1 - count);
    return date.toISOString().slice(0, 10);
  });
}

const number = (value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);

function dayIndex(days) {
  const map = new Map();
  for (const day of Array.isArray(days) ? days : []) {
    if (typeof day?.date !== 'string') continue;
    const previous = map.get(day.date) ?? { tokens: 0, cost: 0 };
    map.set(day.date, { tokens: previous.tokens + number(day.totalTokens), cost: previous.cost + number(day.estimatedCostUsd) });
  }
  return map;
}

function quotaOf(entry) {
  const data = entry?.data;
  const raw = data?.quota?.windows ?? data?.rateLimits ?? [];
  const windows = raw
    .map((window) => ({
      name: windowName(window?.windowMinutes),
      minutes: window?.windowMinutes,
      left: 1 - Math.min(100, Math.max(0, Number(window?.usedPercent) || 0)) / 100,
      reset: Date.parse(window?.resetsAt ?? '')
    }))
    .filter((window) => window.name);
  return {
    windows,
    at: Date.parse(data?.quota?.updatedAt ?? data?.rateLimitsUpdatedAt ?? ''),
    banked: number(data?.quota?.banked ?? data?.rateLimitResetCredits?.availableCount)
  };
}

export function fromApi(json, { now = new Date(), timeZone = 'Europe/Madrid', devices: config = [], infoUrl = '' } = {}) {
  const days30 = lastDays(30, timeZone, now);
  const days7 = days30.slice(-7);
  const today = days30.at(-1);

  const series = Object.fromEntries(SERVICES.map((service) => [service, dayIndex(json?.[service]?.data?.days)]));
  const days = days30.map((date) =>
    Object.fromEntries(SERVICES.map((service) => [service, series[service].get(date)?.tokens ?? 0]))
  );
  const sumOver = (dates, field = 'tokens') =>
    SERVICES.reduce((total, service) => total + dates.reduce((sum, date) => sum + (series[service].get(date)?.[field] ?? 0), 0), 0);

  const apiDevices = Array.isArray(json?.devices) ? json.devices : [];
  const wanted = config.length
    ? config
    : apiDevices.map((device) => ({ id: device.collectorId, name: device.collectorId, note: '', limit: DEFAULT_LIMIT }));
  const devices = wanted.map((meta) => {
    const raw = apiDevices.find((device) => device?.collectorId === meta.id) ?? {};
    const parts = {};
    const perDay = { today: 0, d7: 0, d30: 0 };
    const stamps = [];
    for (const service of SERVICES) {
      const index = dayIndex(raw[service]?.data?.days);
      const sum = (dates) => dates.reduce((total, date) => total + (index.get(date)?.tokens ?? 0), 0);
      parts[service] = sum(days30);
      perDay.today += sum([today]);
      perDay.d7 += sum(days7);
      perDay.d30 += parts[service];
      const stamp = Date.parse(raw[service]?.data?.generatedAt ?? '');
      if (Number.isFinite(stamp)) stamps.push(stamp);
    }
    return { name: meta.name, note: meta.note, limit: meta.limit, at: stamps.length ? Math.max(...stamps) : NaN, parts, ...perDay };
  });

  return {
    quotas: { claude: quotaOf(json?.claude), codex: quotaOf(json?.codex), opencode: quotaOf(json?.opencode) },
    days,
    totals: { today: sumOver([today]), d7: sumOver(days7), d30: sumOver(days30), cost30: sumOver(days30, 'cost') },
    devices,
    infoUrl,
    offline: false,
    updated: hhmm(now, timeZone)
  };
}

export async function run({ url, out, timeZone, devices, infoUrl }) {
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json', 'cache-control': 'no-cache' },
      signal: AbortSignal.timeout(15_000)
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = formatVars(fromApi(await response.json(), { timeZone, devices, infoUrl }));
    await writeVars(out, text);
    console.log(text);
  } catch (error) {
    // Sin conexion o respuesta rara: se conservan los ultimos datos, marcados.
    await markOffline(out);
    console.log(`API no disponible (${error.message}): se mantienen los ultimos datos`);
  }
}
