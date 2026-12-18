// Datos inventados y deterministas para probar el CLI y hacer capturas sin
// ensenar el uso real de nadie: `ia-tracker html --demo`.
const MODELS = {
  claude: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  codex: ['gpt-5.6', 'gpt-5.6-luna'],
  opencode: ['glm-4.6'],
  gemini: ['gemini-2.5-pro', 'gemini-2.5-flash']
};

function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function demoEvents(days, { seed = 42, providers = Object.keys(MODELS) } = {}) {
  const next = random(seed);
  const events = [];
  days.forEach((day, index) => {
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
    const weekend = weekday === 0 || weekday === 6;
    // Arranque gradual: mas uso en los meses recientes.
    const ramp = 0.25 + 0.75 * (index / Math.max(1, days.length - 1));
    if (next() < (weekend ? 0.55 : 0.12)) return;
    for (const provider of providers) {
      const share = { claude: 1, codex: 0.6, opencode: 0.25, gemini: 0.15 }[provider] ?? 0.2;
      if (next() > share + 0.15) continue;
      const sessions = 1 + Math.floor(next() * 6 * ramp * (weekend ? 0.4 : 1));
      for (let session = 0; session < sessions; session += 1) {
        const models = MODELS[provider];
        const model = models[Math.floor(next() ** 2 * models.length)];
        const scale = 200_000 + next() * 2_500_000 * ramp;
        const hour = 8 + Math.floor(next() * 13);
        events.push({
          provider,
          model,
          ts: Date.parse(`${day}T${String(hour).padStart(2, '0')}:${String(Math.floor(next() * 60)).padStart(2, '0')}:00Z`),
          input: Math.round(scale * 0.04),
          output: Math.round(scale * 0.02),
          cacheRead: Math.round(scale * 0.88),
          cacheWrite: provider === 'claude' ? Math.round(scale * 0.06) : 0,
          cacheWrite1h: 0
        });
      }
    }
  });
  return events;
}
