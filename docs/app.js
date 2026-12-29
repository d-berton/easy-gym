import {extractDocx} from './import/extract-docx.js';
import {buildProgram} from './import/structure.js';
import {buildBbProgram} from './import/structure-bb.js';
import {inflateRaw} from './import/inflate.js';
import {kgFor, roundTo} from './import/calc.js';
import {load, save, validate, emptyArchive, facade, makePlan, persisted} from './store.js';
import {setCount, doneSets, toggleSet, sessionState, loadRest, saveRest} from './session.js';
import {REST_PRESETS, restSeconds, unlockAudio, releaseAudio, ring, expireRest, shiftRest} from './rest.js';
import {weeklyScores, signal, tone, reasonCounts} from './analysis.js';
import {lineChart} from './charts.js';
import {t, setLang, getLang, locale, tempo} from './i18n.js';

const $ = s => document.querySelector(s), main = $('main'), modal = $('dialog');
const esc = v => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const fmt = v => Number(v).toLocaleString(locale(), {maximumFractionDigits: 2});
const fmtInput = v => Number(v).toLocaleString(locale(), {maximumFractionDigits: 2, useGrouping: false});
const LIFTS = ['squat', 'bench', 'deadlift'];
const MARK = {green: '✓', yellow: '!', red: '✕'};
const REASONS = ['pain', 'fatigue', 'technique', 'reduced', 'time', 'other'];
// Hue, then the lightness that keeps the accent readable on dark and on light backgrounds.
const ACCENTS = {cyan: [190, 58, 26], blue: [220, 72, 40], violet: [261, 76, 44], pink: [329, 70, 37], orange: [24, 58, 30], teal: [160, 58, 22]};
const systemDark = matchMedia('(prefers-color-scheme: dark)');

let raw = emptyArchive(), db = facade(raw), page = 'work', pending = null, offline = false, loadFailed = false;
const keyOf = (week, id) => `${week}|${id}`;
// An accessory that the sheet lists as several exercises (e.g. 30°/75°) gets one card each, with its own rating.
const isBb = () => db.program?.kind === 'bb';
const dayLabel = d => {
  if (!/^G\d+$/.test(d.key)) return t(d.key);
  const m = d.label?.match(/^(?:GIORNO|DAY)\s*(\d+)$/i);
  return m ? t('dayN', {n: m[1]}) : esc(d.label || t('dayN', {n: d.key.slice(1)}));
};
const splitId = (slot, i) => i === 0 ? slot : `${slot}#${i + 1}`;
const splitCounts = program => {
  const counts = {};
  for (const d of program.days) for (const s of d.sessions) {
    const n = {};
    for (const i of s.items) if (i.kind === 'schema' && i.slot) n[i.slot] = (n[i.slot] ?? 0) + 1;
    for (const [slot, c] of Object.entries(n)) if (c > 1) counts[slot] = c;
  }
  return counts;
};
const ratingOf = (week, slot) => {
  const ids = Array.from({length: splitCounts(db.program)[slot] ?? 1}, (_, i) => splitId(slot, i));
  const rated = ids.map(id => db.logs[keyOf(week, id)]?.rating).filter(Boolean);
  return ['red', 'yellow', 'green'].find(c => rated.includes(c)) ?? null;
};

// ---------- persistence ----------
async function replaceArchive(data) {
  try { await save(data); } catch { toast(t('err.save')); return false; }
  raw = data; db = facade(raw); loadFailed = false;
  return true;
}
// Updates run one after another, so each one starts from the state the previous one saved.
let queue = Promise.resolve();
const update = (change, options) => (queue = queue.then(() => applyUpdate(change, options)));
async function applyUpdate(change, {redraw = true} = {}) {
  if (loadFailed) { toast(t('err.load')); return false; }
  try {
    const next = structuredClone(raw), d = facade(next);
    const before = d.plan && JSON.stringify([d.plan.logs, d.plan.maxes]);
    change(d);
    if (d.plan && before !== JSON.stringify([d.plan.logs, d.plan.maxes])) d.plan.updatedAt = new Date().toISOString();
    await save(next);
    raw = next; db = facade(raw);
  } catch { toast(t('err.save')); return false; }
  if (redraw) render();
  return true;
}
// A redraw replaces the controls, so focus is given back to the one with the same data attributes.
const focusKey = el => el?.dataset?.act ? el.tagName + JSON.stringify(Object.entries(el.dataset).sort()) : null;
function refocus(key) {
  if (!key) return;
  [...document.querySelectorAll('main [data-act], nav [data-act]')].find(el => focusKey(el) === key)?.focus({preventScroll: true});
}
// After a weight is saved only the cards are redrawn, so the field being edited next keeps focus and its text.
function refreshCards({force = false} = {}) {
  if (main.dataset.page !== 'work') return render();
  const fresh = document.createElement('div');
  fresh.innerHTML = workView();
  const next = fresh.querySelectorAll('.cell'), current = main.querySelectorAll('.cell');
  if (next.length !== current.length) return render();
  const key = focusKey(document.activeElement);
  current.forEach((card, i) => { if (force || !card.contains(document.activeElement)) card.replaceWith(next[i]); });
  if (force) refocus(key);
  updateSession();
}
let toastTimer;
function toast(message) {
  const el = $('#toast');
  el.textContent = message; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 4500);
}

// ---------- look & language ----------
const BROWSER_COLORS = {glass: ['#e9f1f5', '#070d14'], minimal: ['#fafafa', '#0e0e10']};
function applyLook() {
  const mode = db.settings.theme;
  const dark = mode === 'dark' || (mode === 'system' && systemDark.matches);
  const design = db.settings.design === 'minimal' ? 'minimal' : 'glass';
  document.documentElement.dataset.mode = dark ? 'dark' : 'light';
  document.documentElement.dataset.design = design;
  $('meta[name="theme-color"]').content = BROWSER_COLORS[design][+dark];
  const [hue, onDark, onLight] = ACCENTS[Object.hasOwn(ACCENTS, db.settings.accent) ? db.settings.accent : 'cyan'];
  for (const [name, value] of [['--h', hue], ['--l-dark', `${onDark}%`], ['--l-light', `${onLight}%`]]) document.documentElement.style.setProperty(name, value);
  const toggle = $('#mode');
  toggle.setAttribute('aria-label', t(dark ? 'mode.toLight' : 'mode.toDark'));
  toggle.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${dark ? SUN : MOON}"/></svg>`;
  document.querySelectorAll('#design button').forEach(b => {
    const name = t('design.' + b.dataset.value);
    b.setAttribute('aria-label', name);
    b.title = name;
    b.setAttribute('aria-pressed', String(b.dataset.value === design));
  });
}
systemDark.addEventListener('change', () => { applyLook(); });

// ---------- prescriptions ----------
const slotInfo = key => db.program.slots.find(s => s.key === key);
const lastWeight = (week, id, part) => {
  for (let n = week - 1; n >= 1; n--) { const w = db.logs[keyOf(n, id)]?.weights?.[part]; if (w != null) return w; }
  return null;
};

function partText(p) {
  const bits = [];
  if (p.durations) bits.push(`${p.sets}x${p.durations.join(' + ')}`);
  else if (p.role === 'top' && p.rpe != null && p.reps != null) bits.push(`${p.reps}@${fmt(p.rpe)}`);
  else {
    if (p.reps != null && p.sets != null) {
      const r = p.repsMax ? `${p.reps}–${p.repsMax}` : p.reps;
      bits.push(p.order === 'serie×reps' ? `${p.sets}x${r}` : `${r}x${p.sets}s`);
    }
    if (p.rpe != null) bits.push(`@${fmt(p.rpe)}`);
  }
  if (p.tempo) bits.push(tempo(p.tempo));
  if (p.label) bits.push(p.label);
  return bits.join(' · ');
}

// One row per part: either a computed load, a load derived from the top set, or a field the athlete fills in.
function partRows({week, id, parts, lift, sheetKg, sheetText}) {
  const log = db.logs[keyOf(week, id)] ?? {}, weights = log.weights ?? {};
  const topIndex = parts.findIndex(p => p.role === 'top');
  const topKg = topIndex >= 0 ? weights[topIndex] ?? null : null;
  return parts.map((p, i) => {
    const sets = setCount(p);
    const row = {text: partText(p), i, sets, done: doneSets(log, i, sets), tag: p.role === 'top' ? t('part.top') : p.role === 'back-off' ? t('part.work') : null};
    if (p.percent != null && lift && db.maxes?.[lift]) Object.assign(row, {kg: kgFor(db.maxes[lift].kg, p.percent, db.settings.step), note: `${fmt(p.percent)}%`});
    else if (p.relPercent != null) {
      if (topKg != null) Object.assign(row, {kg: roundTo(topKg * p.relPercent / 100, db.settings.step), note: t('backoff.of', {p: fmt(p.relPercent), kg: fmt(topKg)})});
      else Object.assign(row, {note: t('needTop')});
    } else {
      const hints = [];
      const last = lastWeight(week, id, i);
      if (p.rpe != null && p.weightKg != null) hints.push(t('sheet', {kg: fmt(p.weightKg)}));
      else if (sheetText) hints.push(t('sheetText', {text: sheetText}));
      else if (sheetKg != null) hints.push(t('sheet', {kg: fmt(sheetKg)}));
      Object.assign(row, {input: true, last, label: p.rpe != null ? t('weight.rpe', {rpe: fmt(p.rpe)}) : t('weight'), value: weights[i] ?? '', hint: hints.join(' · ')});
      if (isBb() && last != null && weights[i] != null) {
        const diff = weights[i] - last;
        row.delta = diff > 0 ? `▲ +${fmt(diff)} kg` : diff < 0 ? `▼ ${fmt(diff)} kg` : `＝ ${t('delta.same')}`;
      }
    }
    return row;
  });
}

function setsHtml(row, week, id, title) {
  if (!row.sets) return '';
  return `<div class="sets" role="group" aria-label="${esc(t('sets'))}">${Array.from({length: row.sets}, (_, n) =>
    `<button class="set" data-act="set" data-week="${week}" data-id="${esc(id)}" data-part="${row.i}" data-set="${n}" aria-pressed="${row.done.includes(n)}" aria-label="${esc(`${t('set.label', {n: n + 1, t: row.sets})}, ${title}, ${row.text}`)}">${row.done.includes(n) ? '✓' : n + 1}</button>`).join('')}<span class="count">${row.done.length}/${row.sets}</span></div>`;
}

function rowHtml(row, week, id, title) {
  const value = row.kg != null ? `<b class="kg">${fmt(row.kg)} kg</b>` : '';
  const input = row.input ? `<label class="weight"><span>${esc(row.label ?? t('weight'))}${row.hint ? `<small>${esc(row.hint)}</small>` : ''}</span><input inputmode="decimal" data-act="weight" data-week="${week}" data-id="${esc(id)}" data-part="${row.i}" value="${esc(row.value === '' ? '' : fmtInput(row.value))}" placeholder="kg" enterkeyhint="done"></label>${row.last != null ? `<button class="ghost last" data-act="use-last" data-week="${week}" data-id="${esc(id)}" data-part="${row.i}" data-kg="${Number(row.last)}">${esc(t('last.use', {kg: fmt(row.last)}))}</button>` : ''}${row.delta ? `<small class="delta">${esc(row.delta)}</small>` : ''}` : '';
  return `<li>${row.tag ? `<small class="tag">${esc(row.tag)}</small>` : ''}<div class="part"><span>${esc(row.text)}</span>${value}</div>${row.note ? `<small>${esc(row.note)}</small>` : ''}${setsHtml(row, week, id, title)}${input}</li>`;
}

function rateHtml(week, id) {
  const rating = db.logs[keyOf(week, id)]?.rating;
  return `<div class="rate" role="group" aria-label="${esc(t('rate'))}">${['green', 'yellow', 'red'].map(c =>
    `<button data-act="rate" data-week="${week}" data-id="${esc(id)}" data-color="${c}" data-tone="${c}" aria-pressed="${rating === c}" title="${esc(t(c))}" aria-label="${esc(t(c))}">${MARK[c]}</button>`).join('')}</div>`;
}

function cellCard({week, id, title, variant, subs = [], prescription, lift, sheetKg, sheetText}) {
  const log = db.logs[keyOf(week, id)] ?? {};
  let body = '';
  if (prescription.kind === 'test') {
    body = `<li><div class="part"><span>${t('test')}</span></div><label class="weight"><span>${t('test.result')}</span><input inputmode="decimal" data-act="weight" data-week="${week}" data-id="${esc(id)}" data-part="0" value="${esc(log.weights?.[0] ?? '')}" placeholder="kg"></label>${lift && log.weights?.[0] ? `<button class="ghost" data-act="use-max" data-lift="${esc(lift)}" data-kg="${Number(log.weights[0])}">${t('test.use')}</button>` : ''}</li>`;
  } else if (prescription.kind === 'total') {
    body = `<li><div class="part"><span>${t('total', {a: Number(prescription.totalReps[0]), b: Number(prescription.totalReps[1])})}</span></div></li>`;
  } else if (prescription.kind === 'prescription') {
    body = partRows({week, id, parts: prescription.parts, lift, sheetKg, sheetText}).map(r => rowHtml(r, week, id, title)).join('');
  } else return '';
  const reason = log.rating === 'yellow' && (log.reason || log.note)
    ? `<p class="reason" data-tone="yellow">${log.reason ? `<b>${t('reason.' + log.reason)}</b> ` : ''}${esc(log.note ?? '')}</p>` : '';
  return `<section class="cell" data-tone="${log.rating ?? ''}"><header><div><h3 translate="no">${esc(title)}</h3>${variant ? `<small translate="no">${esc(variant)}</small>` : ''}${subs.map(s => `<small translate="no">${esc(s)}</small>`).join('')}</div>${rateHtml(week, id)}</header><ul class="parts">${body}</ul>${reason}</section>`;
}

// ---------- views ----------
function weekChips(program) {
  const scores = weeklyScores(program, db.logs);
  return `<div class="chips weeks" role="tablist" aria-label="${esc(t('week'))}">${scores.map(s =>
    `<button role="tab" data-act="week" data-week="${s.n}" aria-selected="${db.view.week === s.n}" data-tone="${tone(s.score) ?? ''}"><span>${s.n}</span>${s.test ? '<small>T</small>' : ''}</button>`).join('')}${isBb() ? `<button data-act="add-week" class="add" aria-label="${esc(t('week.add'))}" title="${esc(t('week.add'))}">+</button>` : ''}</div>`;
}

function sessionHtml(session, day, week) {
  const cells = week.cells, shown = new Set(), parts = [];
  const add = (slot, extra = {}) => {
    const cell = Object.hasOwn(cells, slot) ? cells[slot] : null;
    if (!cell || shown.has(slot)) return;
    shown.add(slot);
    parts.push(cellCard({week: week.n, id: slot, title: slot, variant: cell.variant, prescription: cell.prescription, lift: slotInfo(slot)?.lift, ...extra}));
  };
  add(session.slot);
  const grouped = new Map();
  session.items.forEach((item, index) => {
    if (item.kind === 'main-ref') add(item.slot);
    else if (item.kind === 'schema' && item.slot) {
      const subs = grouped.get(item.slot) ?? [];
      subs.push({name: item.name, kg: item.kgWritten});
      grouped.set(item.slot, subs);
    } else if (item.kind === 'own') {
      parts.push(cellCard({week: week.n, id: `item:${day.key}:${session.label}:${index}`, title: item.name, subs: item.note ? [item.note] : [], prescription: item.prescription, sheetKg: item.kgWritten, sheetText: item.loadText}));
    } else if (item.kind === 'bare' && item.name) {
      parts.push(`<section class="cell"><header><div><h3 translate="no">${esc(item.name)}</h3></div></header></section>`);
    }
  });
  for (const [slot, subs] of grouped) {
    const cell = Object.hasOwn(cells, slot) ? cells[slot] : null;
    if (subs.length > 1 && cell && !shown.has(slot)) {
      shown.add(slot);
      subs.forEach((sub, i) => parts.push(cellCard({week: week.n, id: splitId(slot, i), title: sub.name, variant: cell.variant, prescription: cell.prescription, lift: slotInfo(slot)?.lift, sheetKg: sub.kg})));
    } else add(slot, {subs: subs.map(sub => sub.kg != null ? `${sub.name} · ${t('sheet', {kg: fmt(sub.kg)})}` : sub.name)});
  }
  return `<div class="session">${isBb() ? '' : `<h2>${esc(t(session.label))}</h2>`}${parts.join('')}</div>`;
}

function workView() {
  const program = db.program;
  const week = program.weeks.find(w => w.n === db.view.week) ?? program.weeks[0];
  const day = program.days.find(d => d.key === db.view.day) ?? program.days[0];
  const dayChips = `<div class="chips days" role="tablist">${program.days.map(d =>
    `<button role="tab" data-act="day" data-day="${esc(d.key)}" aria-selected="${d.key === day.key}">${/^G\d+$/.test(d.key) ? dayLabel(d) : t(d.key + '.s')}</button>`).join('')}</div>`;
  const sessions = day?.sessions.map(s => sessionHtml(s, day, week)).join('') || `<p>${t('day.none')}</p>`;
  const last = program.weeks.at(-1).n;
  const manage = isBb() ? `<section class="manage"><button data-act="add-week">${t('week.add')}</button><p>${t('week.addNote')}</p>${program.weeks.length > 1 && week.n === last ? `<button class="danger" data-act="remove-week" data-week="${week.n}">${t('week.remove', {n: week.n})}</button>` : ''}</section>` : '';
  return `<div class="picker">${weekChips(program)}${dayChips}</div><div id="progress" hidden></div>${sessions}<section id="summary" role="status" hidden></section>${manage}`;
}

function nextStop() {
  const {weeks, days} = db.program;
  const d = Math.max(0, days.findIndex(x => x.key === db.view.day)), w = Math.max(0, weeks.findIndex(x => x.n === db.view.week));
  if (days[d + 1]) {
    const name = /^G\d+$/.test(days[d + 1].key) ? dayLabel(days[d + 1]) : esc(getLang() === 'it' ? t(days[d + 1].key).toLowerCase() : t(days[d + 1].key));
    return {week: weeks[w].n, day: days[d + 1].key, label: t('sum.next', {d: name})};
  }
  return weeks[w + 1] ? {week: weeks[w + 1].n, day: days[0].key, label: t('sum.next', {d: `${t('week').toLowerCase()} ${weeks[w + 1].n}`})} : null;
}

// Progress and end-of-session summary are read from the cards on screen.
function updateSession() {
  const bar = $('#progress'), summary = $('#summary');
  if (!bar || !summary) return;
  const state = sessionState([...main.querySelectorAll('.cell')].filter(c => c.querySelector('.rate')).map(c => ({
    rating: c.dataset.tone || null, total: c.querySelectorAll('.set').length, done: c.querySelectorAll('.set[aria-pressed=true]').length
  })));
  bar.hidden = !state.total;
  bar.innerHTML = state.total ? `<span>${t('sets.progress', {a: state.done, b: state.total})}</span><progress max="${state.total}" value="${state.done}" aria-label="${esc(t('sets.progress', {a: state.done, b: state.total}))}"></progress>` : '';
  summary.hidden = !state.complete;
  if (!state.complete) { summary.innerHTML = ''; return; }
  const next = nextStop();
  const stats = ['green', 'yellow', 'red'].filter(c => state.counts[c]).map(c => `<span data-tone="${c}"><b>${MARK[c]}</b>${state.counts[c]}<span class="sr"> ${esc(t(c))}</span></span>`).join('');
  const lines = [state.total ? t('sets.progress', {a: state.done, b: state.total}) : '', state.unrated ? t('sum.unrated', {n: state.unrated}) : ''].filter(Boolean).join(' · ');
  const html = `<h2>${t('sum.title')}</h2>${stats ? `<div class="stats">${stats}</div>` : ''}${lines ? `<p>${lines}</p>` : ''}${next ? `<button class="primary" data-act="next-day" data-week="${next.week}" data-day="${esc(next.day)}">${next.label}</button>` : ''}`;
  if (summary.innerHTML !== html) summary.innerHTML = html;
}

// Bodybuilding: loads per exercise and week. A steady load is neutral, never an error.
function loadsGrid(program) {
  const rows = program.days.flatMap(d => d.sessions.flatMap(sess => sess.items.map((item, index) => ({item, day: d, id: `item:${d.key}:${sess.label}:${index}`}))))
    .filter(r => r.item.kind === 'own');
  const body = rows.map(({item, id, day}) => {
    let prev = null;
    const cells = program.weeks.map(w => {
      const kg = db.logs[keyOf(w.n, id)]?.weights?.[0];
      if (kg == null) return '<td><i class="none" aria-hidden="true">·</i></td>';
      const arrow = prev == null ? '' : kg > prev ? '▲' : kg < prev ? '▼' : '＝';
      prev = kg;
      return `<td><button data-act="goto" data-week="${w.n}" data-day="${day.key}" class="load" aria-label="${esc(item.name)}, ${t('week')} ${w.n}: ${fmt(kg)} kg">${fmt(kg)}<small>${arrow}</small></button></td>`;
    }).join('');
    return `<tr><th scope="row" translate="no"><span>${esc(item.name)}</span></th>${cells}</tr>`;
  }).join('');
  return `<section class="loads-card"><h2>${t('p.loads')}</h2><div class="grid-scroll"><table class="heat loads"><thead><tr><th></th>${program.weeks.map(w => `<th scope="col">${w.n}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div><p>${t('p.loadsNote')}</p></section>`;
}
// Main lifts only: the representative load of a session is its heaviest known set
// (computed from the max, or entered by the athlete for RPE sets and tests).
const mainSlots = () => db.program.slots.filter(s => s.kind === 'main');
function slotKg(week, slot) {
  const cell = week.cells[slot.key], weights = db.logs[keyOf(week.n, slot.key)]?.weights ?? {};
  if (!cell) return null;
  const known = [];
  if (cell.prescription.kind === 'test') { if (weights[0] != null) known.push(weights[0]); }
  else (cell.prescription.parts ?? []).forEach((p, i) => {
    if (p.percent != null && db.maxes?.[slot.lift]) known.push(kgFor(db.maxes[slot.lift].kg, p.percent, db.settings.step));
    else if (p.relPercent == null && weights[i] != null) known.push(weights[i]);
  });
  return known.length ? Math.max(...known) : null;
}
function liftCharts(program) {
  const ratingNames = {green: t('green'), yellow: t('yellow'), red: t('red')};
  return LIFTS.map(lift => {
    const slots = mainSlots().filter(s => s.lift === lift);
    const series = slots.map(slot => ({key: slot.key, points: program.weeks.flatMap(w => {
      const kg = slotKg(w, slot);
      return kg == null ? [] : [{week: w.n, kg, rating: ratingOf(w.n, slot.key)}];
    })})).filter(s => s.points.length);
    if (!series.length) return '';
    const best = series.flatMap(s => s.points).reduce((a, p) => p.kg > a.kg ? p : a);
    const first = series.flatMap(x => x.points).sort((a, b) => a.week - b.week)[0], last = series.flatMap(x => x.points).sort((a, b) => b.week - a.week)[0];
    const summary = first.week === last.week ? t('p.trendOne', {kg: fmt(first.kg), w: first.week}) : t('p.trend', {a: fmt(first.kg), wa: first.week, b: fmt(last.kg), wb: last.week});
    const chart = lineChart({weeks: program.weeks, series, label: t(lift), fmt, weekWord: t('week'), ratingNames, summary, tableLabel: t('p.table')});
    return `<section class="lift"><div class="line"><h2>${t(lift)}</h2><small>${t('p.best', {kg: fmt(best.kg), w: best.week})}</small></div>${chart}</section>`;
  }).join('');
}

function progressView() {
  const program = db.program, bb = isBb();
  const mainIds = new Set(mainSlots().map(s => s.key));
  for (const [slot, n] of Object.entries(splitCounts(program))) if (mainIds.has(slot)) for (let i = 1; i < n; i++) mainIds.add(splitId(slot, i));
  const include = bb ? () => true : id => mainIds.has(id);
  const scores = weeklyScores(program, db.logs, include), sig = signal(scores);
  const counts = {green: 0, yellow: 0, red: 0};
  for (const s of scores) for (const c of Object.keys(counts)) counts[c] += s.counts[c];
  const hasRatings = counts.green + counts.yellow + counts.red > 0;
  const signalCard = `<section class="signal" data-state="${sig.state}"><small>${t('p.signal')}</small><h2>${t(sig.state === 'insufficient' ? 'p.insufficientTitle' : 'p.' + sig.state)}</h2>${sig.state === 'insufficient' ? `<p>${t('p.insufficient')}</p>` : `<p>${t('p.basis', {weeks: sig.weeks.join(', '), avg: fmt(sig.average)})}</p>`}<p class="foot">${t('p.note')}</p></section>`;
  const bars = scores.map(s => `<button data-act="goto-week" data-week="${s.n}" class="bar" data-tone="${tone(s.score) ?? ''}" data-test="${s.test}" title="${esc(t('week'))} ${s.n}${s.score != null ? ': ' + fmt(s.score) : ''}"><i style="height:${s.score == null ? 0 : Math.max(6, s.score / 2 * 100)}%"></i><span>${s.n}</span></button>`).join('');
  const legend = `<div class="legend">${['green', 'yellow', 'red'].map(c => `<span data-tone="${c}"><b>${MARK[c]}</b>${t(c)}</span>`).join('')}<span><b class="empty"></b>${t('p.unrated')}</span></div>`;
  const reasonLogs = Object.fromEntries(Object.entries(db.logs).filter(([key]) => include(key.slice(key.indexOf('|') + 1))));
  const reasons = Object.entries(reasonCounts(reasonLogs)).sort((a, b) => b[1] - a[1]);
  const charts = bb ? loadsGrid(program) : liftCharts(program);
  if (!hasRatings && !charts) return `<section><p>${t('p.empty')}</p></section>`;
  return `${hasRatings ? signalCard : `<section><p>${t('p.empty')}</p></section>`}
    ${charts}${!bb && charts ? `<section class="legend-card"><h2>${t('p.legend')}</h2>${legend}</section>` : ''}
    ${hasRatings ? `<section><h2>${t('p.weekly')}</h2><div class="bars">${bars}</div><small>${t('p.counts', {g: counts.green, y: counts.yellow, r: counts.red})}</small></section>` : ''}
    ${reasons.length ? `<section><h2>${t('p.reasons')}</h2>${reasons.map(([r, n]) => `<div class="line"><span>${t('reason.' + r)}</span><b>${n}</b></div>`).join('')}</section>` : ''}`;
}

let customRest = false, draft = null;
function restSettings(seg) {
  const current = db.settings.rest, custom = !REST_PRESETS.includes(current);
  const items = REST_PRESETS.map(v => [v, v ? clock(v) : t('pr.rest.off')]);
  const other = `<button data-act="rest-custom" aria-pressed="${custom}" aria-expanded="${custom || customRest}">${custom ? clock(current) : t('pr.rest.custom')}</button></div>`;
  const field = (id, label, value) => `<label>${t(label)}<input id="${id}" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" enterkeyhint="done" value="${value}" placeholder="0"></label>`;
  const form = custom || customRest || draft ? `<form id="custom-rest" novalidate>${field('rest-min', 'pr.rest.min', draft ? esc(draft.min) : custom ? Math.floor(current / 60) : '')}${field('rest-sec', 'pr.rest.sec', draft ? esc(draft.sec) : custom ? current % 60 : '')}<button class="ghost" data-act="rest-save">${t('pr.rest.set')}</button></form>` : '';
  return `<section class="rest-settings"><h2>${t('pr.workout')}</h2><p>${t('pr.rest')}</p>${seg(items, current, 'rest').replace(/<\/div>$/, other)}${form}
    <label class="check"><input type="checkbox" data-act="sound" ${db.settings.sound ? 'checked' : ''}>${t('pr.sound')}</label><p>${t('pr.restNote')}</p></section>`;
}
function saveCustomRest() {
  const seconds = restSeconds($('#rest-min').value, $('#rest-sec').value);
  if (seconds == null) return toast(t('pr.rest.limits'));
  const typed = draft;
  customRest = false; draft = null;
  document.activeElement?.blur();
  update(d => { d.settings.rest = seconds; }).then(ok => { if (!ok) draft = typed; });
}
document.addEventListener('input', e => {
  if (e.target.closest('#custom-rest')) draft = {min: $('#rest-min').value, sec: $('#rest-sec').value};
});

function profileView() {
  const maxes = LIFTS.map(l => `<label>${t(l)}<input inputmode="decimal" data-act="max" data-lift="${l}" value="${db.maxes?.[l] ? fmtInput(db.maxes[l].kg) : ''}" placeholder="0"></label>`).join('');
  const seg = (items, current, act) => `<div class="modes">${items.map(([v, label]) => `<button data-act="${act}" data-value="${v}" aria-pressed="${current === v}">${label}</button>`).join('')}</div>`;
  return `${restSettings(seg)}
    <section><h2>${t('pr.look')}</h2><p>${t('pr.language')}</p>${seg([['it', 'Italiano'], ['en', 'English']], getLang(), 'lang')}
      <p>${t('pr.design')}</p>${seg(['glass', 'minimal'].map(v => [v, t('design.' + v)]), document.documentElement.dataset.design, 'design')}
      <p>${t('pr.theme')}</p>${seg(['system', 'light', 'dark'].map(v => [v, t('theme.' + v)]), db.settings.theme, 'theme')}
      <p>${t('pr.accent')}</p><div class="swatches">${Object.entries(ACCENTS).map(([k, [h]]) => `<button data-act="accent" data-value="${k}" style="--tone:${h}" aria-label="${esc(t('accent.' + k))}" title="${esc(t('accent.' + k))}" aria-pressed="${(db.settings.accent ?? 'cyan') === k}">${(db.settings.accent ?? 'cyan') === k ? '✓' : ''}</button>`).join('')}</div></section>
    ${isBb() ? '' : `<section><h2>${t('pr.maxes')}</h2><div class="fields">${maxes}</div>
      <label>${t('pr.step')}<input inputmode="decimal" data-act="step" value="${fmtInput(db.settings.step)}"></label><p>${t('pr.maxesNote')}</p></section>`}
    <section><h2>${t('pr.data')}</h2><button data-act="export">${t('pr.export')}</button><button data-act="restore">${t('pr.import')}</button>
      <button class="danger" data-act="reset">${t('pr.reset')}</button><p>${t('pr.backupNote')}</p><p id="status"></p></section>`;
}

const dateText = iso => new Date(iso).toLocaleDateString(locale(), {day: 'numeric', month: 'short', year: 'numeric'});
function planCard(p) {
  const active = p.id === raw.activeId;
  const counts = {green: 0, yellow: 0, red: 0};
  for (const log of Object.values(p.logs)) if (counts[log.rating] !== undefined) counts[log.rating]++;
  const rated = counts.green + counts.yellow + counts.red;
  const stats = rated ? `<div class="stats">${['green', 'yellow', 'red'].map(c => `<span data-tone="${c}"><b>${MARK[c]}</b>${counts[c]}</span>`).join('')}</div>` : '';
  const dates = `${t('plan.created', {d: dateText(p.createdAt)})} · ${rated || p.updatedAt !== p.createdAt ? t('plan.activity', {d: dateText(p.updatedAt)}) : t('plan.noActivity')}`;
  return `<section class="plan" data-active="${active}"><header><div><h3 translate="no">${esc(p.name)}</h3>
    <small>${t('plan.kind.' + p.kind)} · ${t(p.program.weeks.length === 1 ? 'plan.week1' : 'plan.weeks', {n: p.program.weeks.length})}${p.archived ? ` · ${t('plan.archived')}` : ''}</small></div></header>
    ${stats}<small>${dates}</small>
    <div class="actions"><button class="primary" data-act="plan-open" data-id="${esc(p.id)}">${t(active ? 'plan.continue' : 'plan.follow')}</button><button data-act="plan-manage" data-id="${esc(p.id)}">${t('plan.manage')}</button></div></section>`;
}
function homeView() {
  const byRecent = (a, b) => b.updatedAt.localeCompare(a.updatedAt);
  const current = raw.plans.find(p => p.id === raw.activeId);
  const others = raw.plans.filter(p => p.id !== raw.activeId && !p.archived).sort(byRecent);
  const history = raw.plans.filter(p => p.id !== raw.activeId && p.archived).sort(byRecent);
  const block = (title, plans) => plans.length ? `<h2 class="group">${t(title)}</h2>${plans.map(planCard).join('')}` : '';
  return `${current ? '' : `<p>${t('home.choose')}</p>`}
    ${current ? `<h2 class="group">${t('home.active')}</h2>${planCard(current)}` : ''}${block('home.others', others)}${block('home.history', history)}
    <button class="primary" data-act="import">${t('home.import')}</button><small class="hint">${t('welcome.pdf')}</small>`;
}
function openManage(id) {
  const p = raw.plans.find(x => x.id === id);
  if (!p) return;
  modal.innerHTML = `<div class="line"><h2>${t('plan.manage')}</h2><button data-act="close">${t('close')}</button></div>
    <label>${t('plan.rename')}<input id="plan-name" value="${esc(p.name)}" maxlength="60"></label>
    <button class="primary" data-act="plan-save" data-id="${esc(id)}">${t('save')}</button>
    <button data-act="plan-archive" data-id="${esc(id)}">${t(p.archived ? 'plan.restore' : 'plan.archive')}</button>
    <button class="danger" data-act="plan-delete" data-id="${esc(id)}">${t('plan.delete')}</button>`;
  modal.showModal();
}
function welcomeView() {
  return `<section class="hero welcome"><small>Easy Gym</small><h1>${t('welcome.title')}</h1><p>${t('welcome.text')}</p>
    <button class="primary" data-act="import">${t('welcome.import')}</button><button data-act="restore">${t('welcome.restore')}</button><small>${t('welcome.pdf')}</small></section>`;
}

function reviewView() {
  const {program, fileName} = pending;
  const colored = program.weeks.reduce((n, w) => n + Object.values(w.cells).filter(c => c.rating).length, 0);
  const questions = program.questions.map(q => `<li>${esc(q.code === 'load-text' ? t('q.load-text', {name: q.name, text: q.text, kg: fmt(q.kg)}) : t('q.bare-lift', {title: q.title, day: t(q.day), session: t(q.session), pick: q.pick}))}</li>`).join('');
  const warn = a => a.code === 'cell-warning' ? t('w.' + a.warning.code, a.warning) : t('a.' + a.code, {...a, calc: a.calc, written: a.written});
  const warnings = program.anomalies.map(a => `<li>${a.week ? `${t('week')} ${a.week}, ${esc(a.slot)}: ` : ''}${esc(warn(a))}</li>`).join('');
  const days = program.days.map(d => `<div class="line"><span>${dayLabel(d)}</span><small>${program.kind === 'bb' ? t('review.exercises', {n: d.sessions[0].items.length}) : d.sessions.map(s => `${t(s.label)}: ${esc(s.slot ?? s.title)}`).join(' · ')}</small></div>`).join('');
  return `<h1>${t('review.title')}</h1>
    <section><h2 translate="no">${esc(fileName)}</h2><p>${t(program.kind === 'bb' ? (program.weeks.length === 1 ? 'plan.week1' : 'plan.weeks') : 'review.summary', {n: program.weeks.length, b: program.blocks})}</p></section>
    ${program.kind === 'bb' ? '' : `<section><h2>${t('review.maxes')}</h2><div class="fields">${LIFTS.map(l => `<label>${t(l)}<input inputmode="decimal" data-review-max="${l}" value="${program.maxes[l] ? fmt(program.maxes[l].value) : ''}" placeholder="0"></label>`).join('')}</div><p>${t('review.maxesNote')}</p></section>`}
    <section><h2>${t('review.days')}</h2>${days}</section>
    ${questions ? `<section class="attention"><h2>${t('review.questions')}</h2><ul class="plain">${questions}</ul></section>` : ''}
    ${colored ? `<section><p>${t('review.colors', {n: colored})}</p><label class="check"><input type="checkbox" id="import-colors" checked>${t('review.importColors')}</label></section>` : ''}
    ${warnings ? `<details><summary>${t('review.warnings', {n: program.anomalies.length})}</summary><ul class="plain">${warnings}</ul></details>` : ''}
    <button class="primary" data-act="confirm-import">${t('review.confirm')}</button><button data-act="cancel-import">${t('review.cancel')}</button>`;
}

const SUN = 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4';
const MOON = 'M21 13.2A9 9 0 1 1 10.8 3a7 7 0 0 0 10.2 10.2Z';
const NAV_ICONS = {
  home: 'M4 5h16M4 12h16M4 19h16',
  work: 'M3 9v6M6 6v12M18 6v12M21 9v6M6 12h12',
  progress: 'M4 20V12M12 20V4M20 20V9',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0'
};

function render() {
  applyLook();
  setLangButtons();
  const hasPlans = raw.plans.length > 0;
  let view = page === 'review' && pending ? 'review' : !hasPlans ? 'welcome' : page === 'review' ? 'home' : page;
  if (view !== 'review' && view !== 'welcome' && !db.program) view = 'home';
  const focused = main.dataset.page === view ? focusKey(document.activeElement) : null;
  main.dataset.page = view;
  if (view !== 'profile') { customRest = false; draft = null; }
  const navShown = hasPlans && view !== 'review';
  const week = view === 'work' ? db.program.weeks.find(w => w.n === db.view.week) ?? db.program.weeks[0] : null;
  const title = {home: t('home.title'), work: week && `${t('week')} ${week.n}${week.test ? ` · ${t('test')}` : ''}`, progress: t('nav.progress'), profile: t('pr.title')}[view];
  $('header').dataset.bare = !navShown;
  $('header .title').textContent = navShown ? title : 'Easy Gym';
  $('header .tools').hidden = navShown;
  $('nav').hidden = !hasPlans || view === 'review';
  $('nav').innerHTML = ['home', 'work', 'progress', 'profile'].map(k => `<button data-act="page" data-page="${k}" class="${view === k ? 'selected' : ''}" aria-label="${esc(t('nav.' + k))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${NAV_ICONS[k]}"/></svg>${t('nav.' + k)}</button>`).join('');
  main.innerHTML = {welcome: welcomeView, review: reviewView, home: homeView, work: workView, progress: progressView, profile: profileView}[view]();
  if (view === 'profile') refreshStatus();
  updateSession();
  document.querySelectorAll('.grid-scroll').forEach(el => { el.scrollLeft = el.scrollWidth; });
  refocus(focused);
  drawRest(); syncWake();
  const chips = $('.chips.weeks'), selected = chips?.querySelector('[aria-selected="true"]');
  if (selected) chips.scrollLeft = selected.offsetLeft - (chips.clientWidth - selected.offsetWidth) / 2;
  markFades();
}

// Fades only the side of a horizontal scroller that still hides content. The mask is set inline and not
// through custom properties, which would restyle every cell of the loads table.
function markFade(el) {
  const max = el.scrollWidth - el.clientWidth;
  const left = el.scrollLeft > 1, right = el.scrollLeft < max - 1;
  let mask = '';
  if (left || right) {
    // The sticky first column of a table stays fully visible.
    const corner = el.querySelector('thead th'), start = corner ? Math.round(corner.getBoundingClientRect().right - el.getBoundingClientRect().left) + 4 : 0;
    const head = left ? `#000 ${start}px,transparent ${start}px,#000 ${start + 24}px` : '#000 0';
    mask = `linear-gradient(to right,${left && !start ? 'transparent,#000 24px' : head},${right ? '#000 calc(100% - 24px),transparent' : '#000 100%'})`;
  }
  if (el.dataset.mask === mask) return;
  el.dataset.mask = mask;
  el.style.webkitMaskImage = el.style.maskImage = mask;
}
const markFades = () => document.querySelectorAll('.chips, .grid-scroll').forEach(markFade);
document.addEventListener('scroll', e => { if (e.target.matches?.('.chips, .grid-scroll')) markFade(e.target); }, {capture: true, passive: true});
addEventListener('resize', markFades);

const setLangButtons = () => document.querySelectorAll('#lang button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.value === getLang())));
async function refreshStatus() {
  const el = $('#status');
  if (!el) return;
  el.textContent = `${t(offline ? 'pr.offline.on' : 'pr.offline.off')} · ${t((await persisted()) ? 'pr.persist.on' : 'pr.persist.off')}`;
}

// ---------- navigation ----------
function setPage(next, {push = false} = {}) {
  page = next;
  const state = {page: next};
  if (push) history.pushState(state, ''); else history.replaceState(state, '');
  render(); scrollTo(0, 0);
}
function openTab(tab) {
  if (tab === page) return;
  // Today (workout) is the root: other tabs stack one level above it so Back always returns to it.
  setPage(tab, {push: ['work', 'home', 'welcome'].includes(history.state?.page)});
}
addEventListener('popstate', ({state}) => {
  modal.open && modal.close();
  page = state?.page ?? (raw.activeId ? 'work' : 'home');
  if (page === 'review' && !pending) page = raw.activeId ? 'work' : 'home';
  render();
});

// ---------- import ----------
async function readSheet(file) {
  try {
    const blocks = await extractDocx(new Uint8Array(await file.arrayBuffer()), inflateRaw);
    let program = buildProgram(blocks);
    if (!program.weeks.length) program = buildBbProgram(blocks);
    if (!program.weeks.length) return toast(t('err.empty'));
    pending = {program, fileName: file.name};
    setPage('review', {push: true});
  } catch { toast(t('err.file')); }
}

function buildLogs(program, withColors) {
  const logs = {}, splits = splitCounts(program);
  for (const w of program.weeks) for (const c of Object.values(w.cells)) {
    const entry = {}, weights = {};
    if (withColors && c.rating) { entry.rating = c.rating; entry.source = 'import'; }
    (c.prescription.parts ?? []).forEach((p, i) => { if (p.weightKg != null && p.percent == null && p.relPercent == null && p.rpe == null) weights[i] = p.weightKg; });
    if (Object.keys(weights).length) entry.weights = weights;
    if (Object.keys(entry).length) logs[keyOf(w.n, c.slot)] = entry;
    if (entry.rating) for (let i = 1; i < (splits[c.slot] ?? 1); i++) logs[keyOf(w.n, splitId(c.slot, i))] = {rating: entry.rating, source: 'import'};
  }
  return logs;
}

async function confirmImport() {
  const {program, fileName} = pending;
  const maxes = {};
  for (const l of program.kind === 'bb' ? [] : LIFTS) {
    const kg = Number(document.querySelector(`[data-review-max="${l}"]`).value.replace(',', '.'));
    if (kg > 0) maxes[l] = {kg, source: 'sheet', date: new Date().toISOString().slice(0, 10)};
  }
  const logs = program.kind === 'bb'
    ? Object.fromEntries(Object.entries(program.initial).map(([id, weights]) => [keyOf(1, id), {weights}]))
    : buildLogs(program, $('#import-colors')?.checked ?? false);
  const lastRated = Math.max(0, ...Object.entries(logs).filter(([, v]) => v.rating).map(([k]) => Number(k.split('|')[0])));
  const week = Math.min(lastRated + 1, program.weeks.at(-1).n);
  const {questions, anomalies, initial, ...stored} = program;
  const plan = makePlan({name: fileName.replace(/\.docx$/i, ''), program: {...stored, importedAt: new Date().toISOString()}, maxes, logs, view: {week, day: program.days[0]?.key ?? null}});
  const ok = await update(d => { d.plans.push(plan); d.activeId = plan.id; }, {redraw: false});
  if (!ok) return;
  pending = null;
  setPage('work');
}

// ---------- rest timer & screen ----------
const STALE = 5 * 60000;
const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
let rest = null, restTimer = null, restOver = false;

function setRest(next) {
  if (rest && !next) releaseAudio();
  rest = next; saveRest(rest);
  restOver = false;
  $('#rest-live').textContent = '';
  clearInterval(restTimer);
  restTimer = rest ? setInterval(drawRest, 500) : null;
  drawRest(); syncWake();
}
function drawRest() {
  if (rest && Date.now() - rest.end > STALE) return setRest(null);
  const box = $('#rest');
  box.hidden = !rest;
  document.body.classList.toggle('resting', Boolean(rest));
  if (!rest) { $('#rest-live').textContent = ''; return; }
  const left = Math.ceil((rest.end - Date.now()) / 1000), over = left <= 0;
  // The flag is stored with the timer, so one rest rings once even across reloads.
  const ended = expireRest(rest, Date.now());
  if (ended) {
    rest = ended.rest;
    saveRest(rest);
    if (ended.audible && db.settings.sound) ring();
  }
  box.dataset.over = over;
  box.setAttribute('aria-label', t('rest'));
  box.querySelector('small').textContent = t(over ? 'rest.over' : 'rest');
  box.querySelector('b').textContent = over ? `+${clock(Math.abs(left))}` : clock(left);
  box.querySelector('[data-act=rest-stop]').setAttribute('aria-label', t('rest.stop'));
  if (over !== restOver) { restOver = over; $('#rest-live').textContent = over ? t('rest.over') : ''; syncWake(); }
}
function addRest(seconds) {
  const next = rest && shiftRest(rest, seconds, Date.now());
  if (next) setRest(next);
}
const prepareSound = () => { if (db.settings.sound) unlockAudio(); };
// After a reload or the background, any tap during a rest is enough to get the audio back.
document.addEventListener('click', () => { if (rest) prepareSound(); }, true);

// The screen stays on only while a session is being worked through, and only where the browser allows it.
let wake = null, waking = false, activeUntil = 0;
const wantsWake = () => main.dataset.page === 'work' && document.visibilityState === 'visible' && (Date.now() < activeUntil || (rest !== null && rest.end > Date.now()));
async function syncWake() {
  if (waking || !navigator.wakeLock?.request) return;
  waking = true;
  try {
    if (wantsWake() && !wake) {
      const lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { if (wake === lock) wake = null; });
      wake = lock;
    }
    if (!wantsWake() && wake) { const lock = wake; wake = null; await lock.release(); }
  } catch {}
  waking = false;
}
const touchSession = () => { activeUntil = Date.now() + 20 * 60000; syncWake(); };
document.addEventListener('visibilitychange', () => { drawRest(); syncWake(); });
setInterval(syncWake, 60000);

async function tickSet(week, id, part, set) {
  touchSession();
  if (db.settings.rest) prepareSound();
  const k = keyOf(week, id);
  let checked = false;
  const ok = await update(d => {
    const log = d.logs[k] ?? (d.logs[k] = {});
    checked = toggleSet(log, part, set);
    if (!Object.keys(log).length) delete d.logs[k];
  }, {redraw: false});
  if (!ok) return;
  refreshCards({force: true});
  main.querySelector(`.set[data-week="${week}"][data-id="${CSS.escape(id)}"][data-part="${part}"][data-set="${set}"]`)?.classList.add('pop');
  const by = `${k}|${part}|${set}`;
  if (checked && db.settings.rest) setRest({end: Date.now() + db.settings.rest * 1000, by});
  else if (!checked && rest?.by === by) setRest(null);
}

// ---------- rating dialog ----------
let returnTo = null;
function openReason(week, id) {
  returnTo = focusKey(document.activeElement);
  const log = db.logs[keyOf(week, id)] ?? {};
  modal.innerHTML = `<div class="line"><h2>${t('reason.title')}</h2><button data-act="close">${t('close')}</button></div>
    <div class="reasons">${REASONS.map(r => `<button data-act="reason" data-value="${r}" aria-pressed="${log.reason === r}">${t('reason.' + r)}</button>`).join('')}</div>
    <label>${t('note')}<textarea id="note" rows="3">${esc(log.note ?? '')}</textarea></label>
    <button class="primary" data-act="save-reason" data-week="${week}" data-id="${esc(id)}">${t('save')}</button><button data-act="close">${t('skip')}</button>`;
  modal.showModal();
}

async function rate(week, id, color) {
  touchSession();
  const k = keyOf(week, id), same = db.logs[k]?.rating === color;
  const ok = await update(d => {
    const log = d.logs[k] ?? (d.logs[k] = {});
    if (same) { delete log.rating; delete log.reason; delete log.note; delete log.source; }
    else { log.rating = color; delete log.source; if (color !== 'yellow') { delete log.reason; delete log.note; } }
    if (!Object.keys(log).length) delete d.logs[k];
  });
  if (ok && !same && color === 'yellow') openReason(week, id);
}

// ---------- events ----------
const parseKg = v => { const n = Number(String(v).replace(',', '.')); return v.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : null; };

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const {act, week, id, color, value, day, lift} = el.dataset;
  if (act === 'page') openTab(el.dataset.page);
  else if (act === 'week') update(d => { d.view.week = Number(week); }, {redraw: true});
  else if (act === 'day') update(d => { d.view.day = day; });
  else if (act === 'rate') rate(Number(week), id, color);
  else if (act === 'set') tickSet(Number(week), id, el.dataset.part, Number(el.dataset.set));
  else if (act === 'use-last') {
    const input = el.closest('li').querySelector('input[data-act=weight]');
    input.value = fmtInput(el.dataset.kg);
    saveWeight(Number(week), id, el.dataset.part, Number(el.dataset.kg), {force: true});
  }
  else if (act === 'next-day') {
    await update(d => { d.view.week = Number(week); d.view.day = day; });
    scrollTo(0, 0); main.focus({preventScroll: true});
  }
  else if (act === 'rest') { const seconds = Number(value); customRest = false; draft = null; if (!seconds) setRest(null); else prepareSound(); update(d => { d.settings.rest = seconds; }); }
  else if (act === 'rest-custom') { customRest = true; render(); $('#rest-min').focus(); }
  else if (act === 'rest-save') { e.preventDefault(); prepareSound(); saveCustomRest(); }
  else if (act === 'sound') { if (el.checked) unlockAudio(); }
  else if (act === 'rest-add') { prepareSound(); addRest(Number(value)); }
  else if (act === 'rest-stop') setRest(null);
  else if (act === 'close') modal.close();
  else if (act === 'reason') { modal.querySelectorAll('[data-act="reason"]').forEach(b => b.setAttribute('aria-pressed', String(b === el && b.getAttribute('aria-pressed') !== 'true'))); }
  else if (act === 'save-reason') {
    const picked = modal.querySelector('[data-act="reason"][aria-pressed="true"]')?.dataset.value, note = $('#note').value.trim();
    modal.close();
    update(d => { const log = d.logs[keyOf(Number(week), id)]; if (!log) return; if (picked) log.reason = picked; else delete log.reason; if (note) log.note = note; else delete log.note; });
  }
  else if (act === 'goto-week') { await update(d => { d.view.week = Number(week); }, {redraw: false}); openTab('work'); }
  else if (act === 'chart-col') {
    // A tap anywhere in the column opens the point closest to the finger.
    const gap = point => { const box = point.querySelector('circle').getBoundingClientRect(); return Math.abs(box.top + box.height / 2 - e.clientY); };
    const points = [...el.ownerSVGElement.querySelectorAll(`.pt[data-week="${Number(week)}"]`)];
    points.sort((a, b) => gap(a) - gap(b))[0]?.dispatchEvent(new MouseEvent('click', {bubbles: true}));
  }
  else if (act === 'goto') {
    const target = el.dataset.day ? {key: el.dataset.day} : db.program.days.find(d => d.sessions.some(s => s.slot === el.dataset.slot || s.items.some(i => i.slot === el.dataset.slot)));
    await update(d => { d.view.week = Number(week); if (target) d.view.day = target.key; }, {redraw: false});
    openTab('work');
  }
  else if (act === 'use-max') { const kg = Number(el.dataset.kg); update(d => { d.maxes[lift] = {kg, source: 'test', date: new Date().toISOString().slice(0, 10)}; }).then(() => toast(t('test.used'))); }
  else if (act === 'lang') { setLang(value); update(d => { d.settings.lang = value; }); }
  else if (act === 'theme') update(d => { d.settings.theme = value; });
  else if (act === 'design') update(d => { d.settings.design = value; });
  else if (act === 'add-week') {
    const last = db.program.weeks.at(-1).n, n = last + 1;
    const ok = await update(d => {
      d.program.weeks.push({n, test: false, cells: {}});
      for (const [key, log] of Object.entries(d.logs)) {
        if (!key.startsWith(`${last}|`) || !log.weights) continue;
        d.logs[keyOf(n, key.slice(key.indexOf('|') + 1))] = {weights: {...log.weights}};
      }
      d.view.week = n;
    });
    if (ok) { toast(t('week.added', {n})); scrollTo(0, 0); }
  }
  else if (act === 'remove-week') {
    const n = Number(week);
    if (confirm(t('confirm.removeWeek', {n}))) await update(d => {
      d.program.weeks = d.program.weeks.filter(w => w.n !== n);
      for (const key of Object.keys(d.logs)) if (key.startsWith(`${n}|`)) delete d.logs[key];
      d.view.week = d.program.weeks.at(-1).n;
    });
  }
  else if (act === 'accent') update(d => { d.settings.accent = value; });
  else if (act === 'mode') update(d => { d.settings.theme = document.documentElement.dataset.mode === 'dark' ? 'light' : 'dark'; });
  else if (act === 'import') $('#file').click();
  else if (act === 'plan-open') { await update(d => { d.activeId = id; }, {redraw: false}); openTab('work'); }
  else if (act === 'plan-manage') openManage(id);
  else if (act === 'plan-save') {
    const name = $('#plan-name').value.trim();
    modal.close();
    if (name) update(d => { const p = d.plans.find(x => x.id === id); if (p) p.name = name; });
  }
  else if (act === 'plan-archive') {
    modal.close();
    update(d => {
      const p = d.plans.find(x => x.id === id);
      if (!p) return;
      p.archived = !p.archived;
      if (p.archived && d.activeId === id) d.activeId = null;
    });
  }
  else if (act === 'plan-delete') {
    const p = raw.plans.find(x => x.id === id);
    if (p && confirm(t('confirm.deletePlan', {name: p.name}))) {
      modal.close();
      update(d => { d.plans = d.plans.filter(x => x.id !== id); if (d.activeId === id) d.activeId = null; });
    }
  }
  else if (act === 'restore') $('#backup').click();
  else if (act === 'export') {
    const a = document.createElement('a');
    a.download = `Easy-Gym-${new Date().toISOString().slice(0, 10)}.json`;
    a.href = URL.createObjectURL(new Blob([JSON.stringify(raw)], {type: 'application/json'}));
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  else if (act === 'reset') { if (confirm(t('confirm.reset'))) { await update(d => { d.plans.length = 0; d.activeId = null; }, {redraw: false}); setRest(null); setPage('home'); } }
  else if (act === 'confirm-import') confirmImport();
  else if (act === 'cancel-import') { pending = null; history.back(); }
});

// Chart points are focusable buttons: Enter and Space activate them like a tap.
document.addEventListener('keydown', e => {
  const el = e.target.closest?.('[role="button"][data-act]');
  if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); el.dispatchEvent(new MouseEvent('click', {bubbles: true})); }
});

function saveWeight(week, id, part, kg, options) {
  touchSession();
  update(d => {
    const k = keyOf(week, id), log = d.logs[k] ?? (d.logs[k] = {});
    log.weights = {...log.weights};
    if (kg == null) delete log.weights[part]; else log.weights[part] = kg;
    if (!Object.keys(log.weights).length) delete log.weights;
    if (!Object.keys(log).length) delete d.logs[k];
  }, {redraw: false}).then(ok => ok && refreshCards(options));
}

document.addEventListener('change', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const {act, week, id, part, lift} = el.dataset;
  if (act === 'weight') saveWeight(Number(week), id, part, parseKg(el.value));
  else if (act === 'sound') {
    const sound = el.checked;
    update(d => { d.settings.sound = sound; }, {redraw: false}).then(ok => {
      if (!ok) el.checked = db.settings.sound;
      else if (!sound) releaseAudio();
    });
  }
  else if (act === 'max') {
    const kg = parseKg(el.value);
    update(d => { d.maxes = {...d.maxes}; if (kg) d.maxes[lift] = {kg, source: 'manual', date: new Date().toISOString().slice(0, 10)}; else delete d.maxes[lift]; });
  } else if (act === 'step') {
    const step = parseKg(el.value);
    if (step) update(d => { d.settings.step = step; });
  }
});

modal.addEventListener('close', () => { const key = returnTo; returnTo = null; refocus(key); });

$('#file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) readSheet(f); };
$('#backup').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const data = validate(JSON.parse(await f.text()));
    if (raw.plans.length && !confirm(t('confirm.restore'))) return;
    if (!(await replaceArchive(data))) return;
    setLang(db.settings.lang ?? getLang());
    setRest(null);
    setPage(raw.activeId ? 'work' : 'home');
  } catch { toast(t('err.backup')); }
};
document.querySelectorAll('#lang button').forEach(b => { b.onclick = () => { setLang(b.dataset.value); update(d => { d.settings.lang = b.dataset.value; }); }; });

// ---------- start ----------
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(() => { offline = true; refreshStatus(); }).catch(() => {});
history.scrollRestoration = 'manual';
try { raw = (await load()).archive; db = facade(raw); } catch { loadFailed = true; toast(t('err.load')); }
setLang(db.settings.lang ?? (navigator.language?.startsWith('en') ? 'en' : 'it'));
page = history.state?.page ?? (raw.activeId ? 'work' : 'home');
if (!history.state) history.replaceState({page}, '');
if (page === 'review') page = raw.activeId ? 'work' : 'home';
render();
const stored = loadRest();
if (stored) setRest(stored);
