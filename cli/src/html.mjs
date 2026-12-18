// Informe HTML autocontenido: un mapa de calor por herramienta (estilo
// calendario), cifras clave y tablas por herramienta y modelo. Sin
// dependencias ni peticiones externas: se abre directamente desde el disco.
import { streaks } from './aggregate.mjs';

const LABELS = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode', gemini: 'Gemini CLI' };

// Evita que el JSON cierre la etiqueta <script> o rompa el HTML.
const safeJson = (value) =>
  JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');

export function renderHtml(report, { title = 'Uso de IA' } = {}) {
  const data = { ...report, labels: LABELS, streaks: streaks(report) };
  const escapedTitle = title.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapedTitle}</title>
<style>
:root {
  color-scheme: light;
  --bg: #f6f6f4;
  --surface: #ffffff;
  --line: #e4e4e0;
  --text: #191919;
  --muted: #666666;
  --empty: #ebebe7;
  --l1: #cce3fd; --l2: #84b9f3; --l3: #338ced; --l4: #2370cd; --l5: #0f4a96;
  --focus: #191919;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --bg: #111111; --surface: #191919; --line: #2c2c2c; --text: #efefef; --muted: #9c9c9c;
    --empty: #262626;
    --l1: #0e3d7e; --l2: #1757ac; --l3: #257de0; --l4: #519ced; --l5: #9dc8f7;
    --focus: #efefef;
  }
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --bg: #111111; --surface: #191919; --line: #2c2c2c; --text: #efefef; --muted: #9c9c9c;
  --empty: #262626;
  --l1: #0e3d7e; --l2: #1757ac; --l3: #257de0; --l4: #519ced; --l5: #9dc8f7;
  --focus: #efefef;
}
* { box-sizing: border-box; }
body {
  margin: 0; background: var(--bg); color: var(--text);
  font: 14px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  font-variant-numeric: tabular-nums;
}
main { max-width: 980px; margin: 0 auto; padding: 32px 16px 48px; }
h1 { font-size: 24px; margin: 0 0 4px; letter-spacing: -0.01em; }
h2 { font-size: 15px; margin: 0; }
.sub { color: var(--muted); margin: 0 0 24px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 24px; }
.tile, .card { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; }
.tile { padding: 14px 16px; }
.tile .k { color: var(--muted); font-size: 12px; }
.tile .v { font-size: 22px; font-weight: 600; margin-top: 2px; }
.tile .d { color: var(--muted); font-size: 12px; }
.card { padding: 18px 16px; margin-bottom: 16px; }
.bar { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; margin-bottom: 14px; }
.seg { display: inline-flex; border: 1px solid var(--line); border-radius: 8px; padding: 2px; }
.seg button {
  border: 0; background: transparent; color: var(--muted); font: inherit; font-size: 13px;
  padding: 5px 12px; border-radius: 6px; cursor: pointer; min-height: 32px;
}
.seg button[aria-pressed="true"] { background: var(--empty); color: var(--text); font-weight: 600; }
.seg button:focus-visible, .cell:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
.row { margin-top: 16px; }
.row-head { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 6px; font-size: 13px; }
.row-head span { color: var(--muted); }
.scroll { overflow-x: auto; padding-bottom: 4px; }
.months, .grid { display: grid; grid-auto-flow: column; grid-auto-columns: 11px; gap: 3px; }
.months { font-size: 10px; color: var(--muted); height: 14px; }
.months span { white-space: nowrap; }
.grid { grid-template-rows: repeat(7, 11px); }
.cell { width: 11px; height: 11px; border-radius: 2px; background: var(--empty); }
.cell.pad { visibility: hidden; }
.cell[data-l="1"] { background: var(--l1); } .cell[data-l="2"] { background: var(--l2); }
.cell[data-l="3"] { background: var(--l3); } .cell[data-l="4"] { background: var(--l4); }
.cell[data-l="5"] { background: var(--l5); }
.legend { display: flex; align-items: center; gap: 3px; color: var(--muted); font-size: 12px; }
.legend .cell { display: inline-block; }
.legend span { margin: 0 4px; }
.tip {
  position: fixed; z-index: 10; pointer-events: none; background: var(--surface); color: var(--text);
  border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; font-size: 12px;
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.12); min-width: 170px; display: none;
}
.tip b { display: block; margin-bottom: 4px; }
.tip div { display: flex; justify-content: space-between; gap: 16px; }
.tip div span:first-child { color: var(--muted); }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th, td { text-align: right; padding: 7px 8px; border-bottom: 1px solid var(--line); white-space: nowrap; }
th:first-child, td:first-child { text-align: left; }
th { color: var(--muted); font-weight: 500; font-size: 12px; }
td.name { white-space: normal; }
td .tag { color: var(--muted); font-size: 11px; display: block; }
.note { color: var(--muted); font-size: 12px; margin: 8px 0 0; }
footer { color: var(--muted); font-size: 12px; margin-top: 24px; }
</style>
</head>
<body>
<main>
  <h1>${escapedTitle}</h1>
  <p class="sub" id="sub"></p>
  <section class="tiles" id="tiles" aria-label="Resumen"></section>
  <section class="card" aria-labelledby="heat-title">
    <div class="bar">
      <h2 id="heat-title">Uso diario por herramienta</h2>
      <div class="seg" role="group" aria-label="Medida">
        <button type="button" data-metric="tokens" aria-pressed="true">Tokens</button>
        <button type="button" data-metric="cost" aria-pressed="false">Coste estimado</button>
      </div>
    </div>
    <div id="rows"></div>
    <div class="bar" style="margin: 14px 0 0">
      <p class="note" style="margin:0">Cada fila usa su propia escala (quintiles de los días con uso).</p>
      <div class="legend" aria-hidden="true"><span>Menos</span><i class="cell"></i><i class="cell" data-l="1"></i><i class="cell" data-l="2"></i><i class="cell" data-l="3"></i><i class="cell" data-l="4"></i><i class="cell" data-l="5"></i><span>Más</span></div>
    </div>
  </section>
  <section class="card" aria-labelledby="prov-title">
    <h2 id="prov-title" style="margin-bottom:10px">Por herramienta</h2>
    <div class="scroll"><table id="providers"></table></div>
  </section>
  <section class="card" aria-labelledby="model-title">
    <h2 id="model-title" style="margin-bottom:10px">Por modelo</h2>
    <div class="scroll"><table id="models"></table></div>
    <p class="note" id="unpriced"></p>
  </section>
  <footer id="foot"></footer>
</main>
<div class="tip" id="tip" role="status"></div>
<script id="data" type="application/json">${safeJson(data)}</script>
<script>
(() => {
  const theme = new URLSearchParams(location.search).get('theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  const data = JSON.parse(document.getElementById('data').textContent);
  const $ = (id) => document.getElementById(id);
  const nf = new Intl.NumberFormat('es-ES');
  const compact = new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 1 });
  const usd = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
  const usdSmall = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 });
  const money = (v) => (v > 0 && v < 0.01 ? usdSmall : usd).format(v);
  // Con tokens sin precio, el coste se queda corto: se marca con «*».
  const costOf = (t) => (t.tokens && t.unpricedTokens >= t.tokens ? 'sin precio' : money(t.cost) + (t.unpricedTokens ? ' *' : ''));
  const dayFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const monthFmt = new Intl.DateTimeFormat('es-ES', { month: 'short', timeZone: 'UTC' });
  const asDate = (day) => new Date(day + 'T00:00:00Z');
  const label = (p) => data.labels[p] || p;
  const el = (tag, attrs = {}, text) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  let metric = 'tokens';

  $('sub').textContent = dayFmt.format(asDate(data.range.from)) + ' – ' + dayFmt.format(asDate(data.range.to)) +
    ' · ' + data.range.days + ' días · zona horaria ' + data.timeZone;

  const best = data.days.reduce((a, b) => (b.tokens > a.tokens ? b : a), data.days[0]);
  const tiles = [
    ['Tokens', compact.format(data.totals.tokens), nf.format(data.totals.tokens)],
    ['Coste estimado (API)', money(data.totals.cost), data.totals.unpricedTokens ? 'a precio de lista · *' : 'a precio de lista'],
    ['Días con uso', nf.format(data.streaks.active), 'de ' + data.range.days],
    ['Racha actual', data.streaks.current + ' d', 'la más larga: ' + data.streaks.longest + ' d'],
    ['Día récord', best && best.tokens ? compact.format(best.tokens) : '–', best && best.tokens ? dayFmt.format(asDate(best.date)) : '']
  ];
  for (const [k, v, d] of tiles) {
    const tile = el('div', { class: 'tile' });
    tile.append(el('div', { class: 'k' }, k), el('div', { class: 'v' }, v), el('div', { class: 'd' }, d));
    $('tiles').append(tile);
  }

  const valueOf = (day, provider) => {
    const source = provider ? day.providers[provider] : day;
    return source ? source[metric] : 0;
  };
  const format = (v) => (metric === 'cost' ? money(v) : nf.format(Math.round(v)));

  function thresholds(values) {
    const sorted = values.filter((v) => v > 0).sort((a, b) => a - b);
    if (!sorted.length) return [];
    return [0.2, 0.4, 0.6, 0.8].map((q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]);
  }
  const levelOf = (v, cuts) => (v <= 0 ? 0 : 1 + cuts.filter((c) => v > c).length);

  const tip = $('tip');
  function showTip(target, day, provider) {
    tip.replaceChildren(el('b', {}, dayFmt.format(asDate(day.date))));
    const line = (k, v) => { const d = el('div'); d.append(el('span', {}, k), el('span', {}, v)); tip.append(d); };
    const source = provider ? day.providers[provider] : day;
    line('Tokens', nf.format(source ? source.tokens : 0));
    line('Coste estimado', money(source ? source.cost : 0));
    if (!provider) for (const p of data.providers) if (day.providers[p]) line(label(p), compact.format(day.providers[p].tokens));
    tip.style.display = 'block';
    const r = target.getBoundingClientRect();
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    tip.style.top = (r.top - h - 8 < 8 ? r.bottom + 8 : r.top - h - 8) + 'px';
  }
  const hideTip = () => { tip.style.display = 'none'; };

  function renderRows() {
    const rows = $('rows');
    rows.replaceChildren();
    const lead = (asDate(data.days[0].date).getUTCDay() + 6) % 7; // lunes = 0
    for (const provider of [null, ...data.providers]) {
      const values = data.days.map((d) => valueOf(d, provider));
      const cuts = thresholds(values);
      const total = values.reduce((a, b) => a + b, 0);
      const row = el('div', { class: 'row' });
      const head = el('div', { class: 'row-head' });
      head.append(el('strong', {}, provider ? label(provider) : 'Total'), el('span', {}, metric === 'cost' ? money(total) : compact.format(total) + ' tokens'));
      const scroll = el('div', { class: 'scroll' });
      const months = el('div', { class: 'months', 'aria-hidden': 'true' });
      const grid = el('div', { class: 'grid', role: 'img', 'aria-label': (provider ? label(provider) : 'Total') + ': uso diario' });
      for (let i = 0; i < lead; i++) grid.append(el('i', { class: 'cell pad' }));
      const weeks = Math.ceil((lead + data.days.length) / 7);
      const monthAt = new Array(weeks).fill('');
      data.days.forEach((day, i) => {
        const week = Math.floor((lead + i) / 7);
        // El primer mes solo se rotula si queda sitio antes del siguiente.
        if (day.date.endsWith('-01') || (i === 0 && Number(day.date.slice(8)) <= 10)) monthAt[week] = monthFmt.format(asDate(day.date));
        const cell = el('i', { class: 'cell', tabindex: '-1', 'data-l': String(levelOf(values[i], cuts)) });
        cell.addEventListener('mouseenter', () => showTip(cell, day, provider));
        cell.addEventListener('focus', () => showTip(cell, day, provider));
        cell.addEventListener('mouseleave', hideTip);
        cell.addEventListener('blur', hideTip);
        grid.append(cell);
      });
      monthAt.forEach((m) => months.append(el('span', {}, m)));
      scroll.append(months, grid);
      row.append(head, scroll);
      rows.append(row);
    }
  }

  document.querySelectorAll('[data-metric]').forEach((button) => {
    button.addEventListener('click', () => {
      metric = button.dataset.metric;
      document.querySelectorAll('[data-metric]').forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
      renderRows();
    });
  });
  window.addEventListener('scroll', hideTip, { passive: true });

  function table(node, headers, rows) {
    const thead = el('thead'); const tr = el('tr');
    headers.forEach((h) => tr.append(el('th', { scope: 'col' }, h)));
    thead.append(tr);
    const tbody = el('tbody');
    for (const cells of rows) {
      const row = el('tr');
      cells.forEach((c, i) => {
        const td = el('td', i === 0 ? { class: 'name' } : {});
        if (Array.isArray(c)) { td.append(document.createTextNode(c[0])); td.append(el('span', { class: 'tag' }, c[1])); }
        else td.textContent = c;
        row.append(td);
      });
      tbody.append(row);
    }
    node.replaceChildren(thead, tbody);
  }
  const cols = ['Tokens', 'Entrada', 'Salida', 'Caché leída', 'Caché escrita', 'Coste est.'];
  const nums = (t) => [compact.format(t.tokens), compact.format(t.input), compact.format(t.output), compact.format(t.cacheRead), compact.format(t.cacheWrite), costOf(t)];
  table($('providers'), ['Herramienta', ...cols], data.providers.map((p) => [label(p), ...nums(data.byProvider[p])]));
  table($('models'), ['Modelo', ...cols], data.models.map((m) => [
    [m.model, label(m.provider) + (m.priceKey === 'proveedor' ? ' · coste del proveedor' : m.priceKey ? '' : ' · sin precio')],
    ...nums(m)
  ]));
  if (data.unpricedModels.length) {
    $('unpriced').textContent = '* Sin precio conocido (cuentan tokens, no coste): ' + data.unpricedModels.join(', ') +
      '. Añádelos con --prices.';
  }
  $('foot').textContent = 'Generado con ia-tracker el ' + new Date(data.generatedAt).toLocaleString('es-ES') +
    '. Leído solo de este equipo; el coste es una estimación a precio de lista de la API (tabla del ' + data.pricesUpdated +
    '), no lo que pagas con una suscripción.';
  renderRows();
})();
</script>
</body>
</html>
`;
}
