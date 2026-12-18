// Coste estimado a precio de lista de la API. Con una suscripcion no pagas
// esto: es lo que costarian esos mismos tokens pagando por uso.
import { readFile } from 'node:fs/promises';

const BUNDLED = new URL('./prices.json', import.meta.url);
const PER_MILLION = 1_000_000;

const number = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined);

// Acepta nuestra tabla ({ models: { id: { input, output, ... } } }, en USD por
// millon) o el JSON de LiteLLM (model_prices_and_context_window.json, en USD
// por token).
export function normalizeTable(raw) {
  const models = {};
  const entries = raw && typeof raw.models === 'object' ? raw.models : raw;
  for (const [key, entry] of Object.entries(entries ?? {})) {
    if (!entry || typeof entry !== 'object') continue;
    let price;
    if (number(entry.input) !== undefined && number(entry.output) !== undefined) {
      price = {
        input: entry.input,
        output: entry.output,
        cacheRead: number(entry.cacheRead),
        cacheWrite: number(entry.cacheWrite),
        cacheWrite1h: number(entry.cacheWrite1h),
        fast: number(entry.fast)
      };
    } else if (number(entry.input_cost_per_token) !== undefined && number(entry.output_cost_per_token) !== undefined) {
      const perMillion = (value) => (number(value) === undefined ? undefined : value * PER_MILLION);
      price = {
        input: perMillion(entry.input_cost_per_token),
        output: perMillion(entry.output_cost_per_token),
        cacheRead: perMillion(entry.cache_read_input_token_cost),
        cacheWrite: perMillion(entry.cache_creation_input_token_cost),
        cacheWrite1h: perMillion(entry.cache_creation_input_token_cost_above_1hr)
      };
    } else {
      continue;
    }
    models[normalizeModel(key)] = price;
  }
  return models;
}

// "anthropic/claude-sonnet-4-5-20250929" -> "claude-sonnet-4-5"
export function normalizeModel(model) {
  return String(model ?? '')
    .trim()
    .toLowerCase()
    .replace(/^.*\//, '')
    .replace(/^(?:[a-z]{2}|global)\.anthropic\./, '')
    .replace(/^anthropic\./, '')
    .replace(/-v\d+:\d+$/, '')
    .replace(/[@-](?:\d{8}|\d{4}-\d{2}-\d{2})$/, '');
}

export async function loadPrices(overridePath) {
  const bundled = JSON.parse(await readFile(BUNDLED, 'utf8'));
  const table = normalizeTable(bundled);
  if (overridePath) Object.assign(table, normalizeTable(JSON.parse(await readFile(overridePath, 'utf8'))));
  return { updated: bundled.updated, table };
}

// Coincidencia exacta o, si no, el prefijo mas largo seguido de "-":
// "gpt-5-codex" usa "gpt-5", pero "gpt-5.4" no hereda el precio de "gpt-5".
export function findPrice(model, table) {
  const id = normalizeModel(model);
  if (!id) return null;
  if (table[id]) return { key: id, price: table[id] };
  let best = null;
  for (const key of Object.keys(table)) {
    if (id.startsWith(`${key}-`) && (!best || key.length > best.length)) best = key;
  }
  return best ? { key: best, price: table[best] } : null;
}

export function estimateCost(usage, price) {
  if (!price) return null;
  const write = price.cacheWrite ?? price.input;
  const dollars =
    usage.input * price.input +
    usage.output * price.output +
    usage.cacheRead * (price.cacheRead ?? price.input) +
    usage.cacheWrite * write +
    (usage.cacheWrite1h ?? 0) * (price.cacheWrite1h ?? write);
  return (dollars / PER_MILLION) * (usage.fast && price.fast ? price.fast : 1);
}
