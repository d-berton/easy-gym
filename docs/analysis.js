// Trend analysis from the user's traffic light. Pure functions, no DOM.
// The colour measures how a session went, not how strong the athlete is: strength shows up in logged loads.
export const SCORE = {green: 2, yellow: 1, red: 0};

// logs: { "<week>|<cellId>": {rating, ...} }
export function weeklyScores(program, logs, include = () => true) {
  return program.weeks.map(w => {
    const counts = {green: 0, yellow: 0, red: 0};
    const prefix = `${w.n}|`;
    for (const [key, log] of Object.entries(logs)) if (key.startsWith(prefix) && include(key.slice(prefix.length)) && counts[log.rating] !== undefined) counts[log.rating]++;
    const rated = counts.green + counts.yellow + counts.red;
    const score = rated ? (counts.green * 2 + counts.yellow) / rated : null;
    return {n: w.n, test: w.test, rated, counts, score};
  });
}

const slope = points => {
  const n = points.length, mx = points.reduce((a, p) => a + p.x, 0) / n, my = points.reduce((a, p) => a + p.y, 0) / n;
  const den = points.reduce((a, p) => a + (p.x - mx) ** 2, 0);
  return den ? points.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / den : 0;
};

// States: insufficient | improving | worsening | steady (good) | stall (steady but below target)
export function signal(scores, {window = 4, minRated = 3, threshold = 0.2, good = 1.6} = {}) {
  const valid = scores.filter(s => s.rated >= minRated && !s.test && s.score != null);
  const recent = valid.slice(-window);
  if (recent.length < 3) return {state: 'insufficient', weeks: recent.map(s => s.n)};
  const change = slope(recent.map(s => ({x: s.n, y: s.score})));
  const average = recent.reduce((a, s) => a + s.score, 0) / recent.length;
  const state = change >= threshold ? 'improving' : change <= -threshold ? 'worsening' : average >= good ? 'steady' : 'stall';
  return {state, slope: change, average, weeks: recent.map(s => s.n)};
}

export const tone = score => score == null ? null : score >= 1.6 ? 'green' : score >= 0.8 ? 'yellow' : 'red';

export function reasonCounts(logs) {
  const out = {};
  for (const log of Object.values(logs)) if (log.rating === 'yellow' && log.reason) out[log.reason] = (out[log.reason] ?? 0) + 1;
  return out;
}
