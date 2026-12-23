// SVG line chart for one lift: one line per session slot (e.g. SQUAT 1, SQUAT 2), one marker per week.
// The marker carries the traffic light (shape + colour), so colour is never the only signal.
const W = 340, H = 176, PAD = {l: 40, r: 14, t: 14, b: 26}, INSET = 12;
const MARK = {green: '✓', yellow: '!', red: '✕'};
const esc = v => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export function niceScale(values) {
  const lo = Math.min(...values), hi = Math.max(...values);
  const span = Math.max(hi - lo, 10);
  const step = [5, 10, 20, 25, 50, 100].find(s => span / s <= 4) ?? 100;
  const min = Math.floor((lo - span * 0.15) / step) * step, max = Math.ceil((hi + span * 0.15) / step) * step;
  const ticks = [];
  for (let v = min; v <= max + 1e-9; v += step) ticks.push(v);
  return {min, max, ticks};
}

// weeks: [{n, test}]; series: [{key, points: [{week, kg, rating}]}]
export function lineChart({weeks, series, label, fmt, weekWord, ratingNames, summary = '', tableLabel = '', tableWord = ''}) {
  const all = series.flatMap(s => s.points.map(p => p.kg));
  if (!all.length) return '';
  const {min, max, ticks} = niceScale(all);
  const left = PAD.l, right = W - PAD.r, top = PAD.t, bottom = H - PAD.b;
  const x = i => weeks.length === 1 ? (left + right) / 2 : left + INSET + i * (right - left - INSET * 2) / (weeks.length - 1);
  const y = kg => bottom - (kg - min) / (max - min) * (bottom - top);
  const index = new Map(weeks.map((w, i) => [w.n, i]));

  const grid = ticks.map(v => `<line class="grid" x1="${left}" x2="${right}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="tick" x="${left - 6}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end">${fmt(v)}</text>`).join('');
  const axis = weeks.map((w, i) => `<text class="tick" x="${x(i).toFixed(1)}" y="${H - 8}" text-anchor="middle">${w.n}${w.test ? 'T' : ''}</text>`).join('');

  const step = weeks.length > 1 ? (right - left - INSET * 2) / (weeks.length - 1) : INSET * 2;
  const columns = weeks.map((w, i) => series.some(s => s.points.some(p => p.week === w.n)) ? `<rect class="col" data-act="chart-col" data-week="${w.n}" aria-hidden="true" x="${(x(i) - step / 2).toFixed(1)}" y="0" width="${step.toFixed(1)}" height="${H}"/>` : '').join('');

  const lines = series.map((s, k) => {
    const pts = s.points.filter(p => index.has(p.week)).sort((a, b) => index.get(a.week) - index.get(b.week));
    let d = '', prev = -2;
    for (const p of pts) {
      const i = index.get(p.week);
      d += `${i === prev + 1 ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.kg).toFixed(1)} `;
      prev = i;
    }
    return `<path class="line s${k}" d="${d.trim()}"/>`;
  }).join('');

  const markers = series.map((s, k) => s.points.filter(p => index.has(p.week)).map(p => {
    const cx = x(index.get(p.week)).toFixed(1), cy = y(p.kg).toFixed(1);
    const name = `${s.key}, ${weekWord} ${p.week}: ${fmt(p.kg)} kg${p.rating ? ` - ${ratingNames[p.rating]}` : ''}`;
    return `<g class="pt s${k}" data-act="goto" data-week="${p.week}" data-slot="${esc(s.key)}" data-tone="${p.rating ?? ''}" role="button" tabindex="0" aria-label="${esc(name)}"><title>${esc(name)}</title><circle cx="${cx}" cy="${cy}" r="9.5" class="hit"/><circle cx="${cx}" cy="${cy}" r="7"/><text class="val" x="${Math.min(Math.max(+cx, 22), W - 22)}" y="${Math.max(+cy - 13, 10).toFixed(1)}" text-anchor="middle">${fmt(p.kg)}</text>${p.rating ? `<text x="${cx}" y="${(+cy + 3.4).toFixed(1)}" text-anchor="middle">${MARK[p.rating]}</text>` : ''}</g>`;
  }).join('')).join('');

  const legend = series.length > 1 ? `<div class="key">${series.map((s, k) => `<span><svg viewBox="0 0 26 8" aria-hidden="true"><path class="line s${k}" d="M1 4H25"/></svg>${esc(s.key)}</span>`).join('')}</div>` : '';
  const byWeek = new Map(weeks.map(w => [w.n, series.map(() => null)]));
  series.forEach((s, k) => s.points.forEach(p => { if (byWeek.has(p.week)) byWeek.get(p.week)[k] = p; }));
  const rows = [...byWeek].filter(([, cells]) => cells.some(Boolean)).map(([n, cells]) => `<tr><th scope="row">${n}</th>${cells.map(p => `<td>${p ? `${fmt(p.kg)}${p.rating ? ` <span aria-hidden="true">${MARK[p.rating]}</span><span class="sr">${esc(ratingNames[p.rating])}</span>` : ''}` : '–'}</td>`).join('')}</tr>`).join('');
  const table = `<details class="data"><summary>${esc(tableLabel)}</summary><table><thead><tr><th scope="col">${esc(weekWord)}</th>${series.map(s => `<th scope="col">${esc(s.key)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></details>`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="group" aria-label="${esc(label)}">${columns}${grid}${axis}${lines}${markers}</svg>${legend}${summary ? `<p class="trend">${esc(summary)}</p>` : ''}${table}`;
}
