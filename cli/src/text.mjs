// Salida de terminal: resumen por herramienta y modelo, y tabla diaria.
import { streaks } from './aggregate.mjs';

const LABELS = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode', gemini: 'Gemini CLI' };
const integer = new Intl.NumberFormat('es-ES');
const compact = new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 1 });
const money = (value) => `$${value.toFixed(value > 0 && value < 0.01 ? 4 : 2)}`;

function table(headers, rows) {
  const widths = headers.map((header, index) => Math.max(header.length, ...rows.map((row) => String(row[index]).length)));
  const line = (cells) =>
    cells.map((cell, index) => (index === 0 ? String(cell).padEnd(widths[index]) : String(cell).padStart(widths[index]))).join('  ');
  return [line(headers), widths.map((width) => '-'.repeat(width)).join('  '), ...rows.map(line)].join('\n');
}

const sumDays = (days, provider) =>
  days.reduce(
    (total, day) => {
      const source = provider ? day.providers[provider] : day;
      if (source) {
        total.tokens += source.tokens;
        total.cost += source.cost;
        total.unpricedTokens += source.unpricedTokens;
      }
      return total;
    },
    { tokens: 0, cost: 0, unpricedTokens: 0 }
  );

export function renderSummary(report) {
  const today = report.days.slice(-1);
  const week = report.days.slice(-7);
  const cell = ({ tokens, cost, unpricedTokens }) => {
    if (!tokens) return '-';
    if (unpricedTokens >= tokens) return `${compact.format(tokens)} · sin precio`;
    return `${compact.format(tokens)} · ${money(cost)}${unpricedTokens ? '*' : ''}`;
  };
  // Columnas: hoy, 7 dias (si el periodo es mas largo) y el periodo completo.
  const spans = [['Hoy', today], ...(report.days.length > 7 ? [['7 días', week]] : []), ...(report.days.length > 1 ? [[`${report.range.days} días`, report.days]] : [])];
  const rows = [...report.providers, null].map((provider) => [
    provider ? LABELS[provider] ?? provider : 'Total',
    ...spans.map(([, days]) => cell(sumDays(days, provider)))
  ]);
  const { current, longest, active } = streaks(report);
  const out = [
    `Uso de IA del ${report.range.from} al ${report.range.to} (${report.timeZone})`,
    '',
    table(['Herramienta', ...spans.map(([label]) => label)], rows),
    '',
    `Días con uso: ${active} de ${report.range.days} · racha actual ${current} d · la más larga ${longest} d`
  ];
  if (report.models.length) {
    out.push(
      '',
      table(
        ['Modelo', 'Herramienta', 'Tokens', 'Coste est.'],
        report.models
          .slice(0, 12)
          .map((model) => [
            model.model,
            LABELS[model.provider] ?? model.provider,
            compact.format(model.tokens),
            model.unpricedTokens ? 'sin precio' : money(model.cost)
          ])
      )
    );
  } else {
    out.push('', 'No se ha encontrado uso. ¿Están las sesiones en las rutas por defecto? Prueba --help.');
  }
  out.push('', `Coste estimado a precio de lista de la API (tabla del ${report.pricesUpdated}); con suscripción no pagas esto.`);
  if (report.unpricedModels.length) out.push(`* Sin precio conocido: ${report.unpricedModels.join(', ')} (añádelos con --prices).`);
  return out.join('\n');
}

export function renderDaily(report) {
  const rows = report.days
    .filter((day) => day.tokens > 0)
    .map((day) => [
      day.date,
      ...report.providers.map((provider) => (day.providers[provider] ? integer.format(day.providers[provider].tokens) : '-')),
      integer.format(day.tokens),
      money(day.cost)
    ]);
  if (!rows.length) return 'Sin uso en el periodo.';
  return table(['Día', ...report.providers.map((provider) => LABELS[provider] ?? provider), 'Total', 'Coste est.'], rows);
}
