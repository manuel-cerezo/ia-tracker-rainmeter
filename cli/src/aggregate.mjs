// Agrupa los eventos por dia (en la zona horaria elegida), proveedor y modelo,
// y calcula el coste estimado. El resultado es el JSON que exporta el CLI.
import { eventTokens } from './collect.mjs';
import { estimateCost, findPrice } from './pricing.mjs';

export const SCHEMA = 'ia-tracker/usage@1';

export function systemTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export function assertTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone });
    return timeZone;
  } catch {
    throw new Error(`Zona horaria no valida: ${timeZone}`);
  }
}

export function dayKeyer(timeZone) {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  return (date) => {
    const parts = format.formatToParts(date);
    return ['year', 'month', 'day'].map((type) => parts.find((part) => part.type === type).value).join('-');
  };
}

const addDays = (day, offset) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};

// Los ultimos `count` dias de calendario, de mas antiguo a hoy.
export function lastDays(count, timeZone, now = new Date()) {
  const today = dayKeyer(timeZone)(now);
  return Array.from({ length: count }, (_, index) => addDays(today, index - count + 1));
}

// Instante a partir del cual leer: un dia de margen antes del primer dia, para
// cubrir cualquier desfase horario. Lo que caiga fuera se descarta al agrupar.
export const sinceFor = (firstDay) => Date.parse(`${firstDay}T00:00:00Z`) - 86_400_000;

// unpricedTokens: tokens de modelos sin precio conocido, que no suman coste.
const emptyTotals = () => ({ tokens: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, unpricedTokens: 0 });

function addTo(target, event, tokens, cost) {
  target.tokens += tokens;
  target.input += event.input;
  target.output += event.output;
  target.cacheRead += event.cacheRead;
  target.cacheWrite += event.cacheWrite + event.cacheWrite1h;
  target.cost += cost ?? 0;
  if (cost === null) target.unpricedTokens += tokens;
}

const roundCost = (value) => Math.round(value * 10_000) / 10_000;

function finish(totals) {
  return { ...totals, cost: roundCost(totals.cost) };
}

export function aggregate(events, { days, timeZone, prices, providers, now = new Date() }) {
  const keyOf = dayKeyer(timeZone);
  const range = new Set(days);
  const byDay = new Map(days.map((day) => [day, { total: emptyTotals(), providers: {} }]));
  const models = new Map();
  const totals = emptyTotals();
  const byProvider = {};
  const unpriced = new Set();

  for (const event of events) {
    const day = keyOf(new Date(event.ts));
    if (!range.has(day)) continue;
    const tokens = eventTokens(event);
    const match = findPrice(event.model, prices.table);
    const cost = event.cost ?? estimateCost(event, match?.price);
    if (cost === null) unpriced.add(`${event.provider}/${event.model}`);

    const bucket = byDay.get(day);
    addTo(bucket.total, event, tokens, cost);
    bucket.providers[event.provider] ??= emptyTotals();
    addTo(bucket.providers[event.provider], event, tokens, cost);
    byProvider[event.provider] ??= emptyTotals();
    addTo(byProvider[event.provider], event, tokens, cost);
    addTo(totals, event, tokens, cost);

    const modelKey = `${event.provider}\u0000${event.model}`;
    if (!models.has(modelKey)) {
      models.set(modelKey, {
        provider: event.provider,
        model: event.model,
        priceKey: event.cost !== undefined ? 'proveedor' : match?.key ?? null,
        ...emptyTotals()
      });
    }
    addTo(models.get(modelKey), event, tokens, cost);
  }

  const seenProviders = providers.filter((provider) => byProvider[provider]);
  return {
    schema: SCHEMA,
    generatedAt: now.toISOString(),
    timeZone,
    currency: 'USD',
    pricesUpdated: prices.updated,
    range: { from: days[0], to: days.at(-1), days: days.length },
    providers: seenProviders,
    totals: finish(totals),
    byProvider: Object.fromEntries(seenProviders.map((provider) => [provider, finish(byProvider[provider])])),
    days: days.map((date) => {
      const bucket = byDay.get(date);
      return {
        date,
        ...finish(bucket.total),
        providers: Object.fromEntries(
          Object.entries(bucket.providers).map(([provider, value]) => [provider, finish(value)])
        )
      };
    }),
    models: [...models.values()].map(finish).sort((a, b) => b.cost - a.cost || b.tokens - a.tokens),
    unpricedModels: [...unpriced].sort()
  };
}

// Rachas de dias con uso, contando hasta hoy (o ayer si hoy aun no hay uso).
export function streaks(report) {
  let longest = 0;
  let run = 0;
  for (const day of report.days) {
    run = day.tokens > 0 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  let current = 0;
  const days = [...report.days];
  if (days.length && days.at(-1).tokens === 0) days.pop();
  for (let index = days.length - 1; index >= 0 && days[index].tokens > 0; index -= 1) current += 1;
  return { current, longest, active: report.days.filter((day) => day.tokens > 0).length };
}
