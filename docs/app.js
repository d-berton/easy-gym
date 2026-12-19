import {extractDocx} from './import/extract-docx.js';
import {buildProgram} from './import/structure.js';
import {inflateRaw} from './import/inflate.js';
import {kgFor, roundTo} from './import/calc.js';
import {load, save, validate, emptyArchive, persisted} from './store.js';
import {weeklyScores, signal, tone, reasonCounts} from './analysis.js';
import {t, setLang, getLang, locale, tempo} from './i18n.js';

const $ = s => document.querySelector(s), main = $('main'), modal = $('dialog');
const esc = v => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const fmt = v => Number(v).toLocaleString(locale(), {maximumFractionDigits: 2});
const LIFTS = ['squat', 'bench', 'deadlift'];
const MARK = {green: '✓', yellow: '!', red: '✕'};
const REASONS = ['pain', 'fatigue', 'technique', 'reduced', 'time', 'other'];
const systemDark = matchMedia('(prefers-color-scheme: dark)');

let db = emptyArchive(), page = 'work', pending = null, offline = false;
const keyOf = (week, id) => `${week}|${id}`;

// ---------- persistence ----------
async function update(change, {redraw = true} = {}) {
  const next = structuredClone(db);
  change(next);
  try { await save(next); db = next; }
  catch { toast(t('err.save')); return false; }
  if (redraw) render();
  return true;
}
let toastTimer;
function toast(message) {
  const el = $('#toast');
  el.textContent = message; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 4500);
}

// ---------- look & language ----------
function applyLook() {
  const mode = db.settings.theme;
  const dark = mode === 'dark' || (mode === 'system' && systemDark.matches);
  document.documentElement.dataset.mode = dark ? 'dark' : 'light';
  $('meta[name="theme-color"]').content = dark ? '#070d14' : '#e9f1f5';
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
  if (p.durations) bits.push(`${p.sets} × ${p.durations.join(' + ')}`);
  else if (p.reps != null && p.sets != null) {
    const r = p.repsMax ? `${p.reps}–${p.repsMax}` : p.reps;
    bits.push(p.order === 'serie×reps' ? t('sets.reps', {s: p.sets, r}) : t('reps.sets', {r, s: p.sets}));
  }
  if (p.rpe != null) bits.push(`RPE ${fmt(p.rpe)}`);
  if (p.tempo) bits.push(tempo(p.tempo));
  if (p.label) bits.push(p.label);
  return bits.join(' · ');
}

// One row per part: either a computed load, a load derived from the top set, or a field the athlete fills in.
function partRows({week, id, parts, lift, sheetKg}) {
  const log = db.logs[keyOf(week, id)] ?? {}, weights = log.weights ?? {};
  const topIndex = parts.findIndex(p => p.role === 'top');
  const topKg = topIndex >= 0 ? weights[topIndex] ?? null : null;
  return parts.map((p, i) => {
    const row = {text: partText(p), i};
    if (p.percent != null && lift && db.maxes?.[lift]) Object.assign(row, {kg: kgFor(db.maxes[lift].kg, p.percent, db.settings.step), note: `${fmt(p.percent)}%`});
    else if (p.relPercent != null) {
      if (topKg != null) Object.assign(row, {kg: roundTo(topKg * p.relPercent / 100, db.settings.step), note: t('backoff', {p: fmt(p.relPercent)})});
      else Object.assign(row, {note: t('needTop')});
    } else {
      const hints = [];
      const last = lastWeight(week, id, i);
      if (sheetKg != null) hints.push(t('sheet', {kg: fmt(sheetKg)}));
      if (last != null) hints.push(t('last', {kg: fmt(last)}));
      Object.assign(row, {input: true, value: weights[i] ?? '', hint: hints.join(' · ')});
    }
    return row;
  });
}

function rowHtml(row, week, id) {
  const value = row.kg != null ? `<b class="kg">${fmt(row.kg)} kg</b>` : '';
  const input = row.input ? `<label class="weight"><span>${t('weight')}</span><input inputmode="decimal" data-act="weight" data-week="${week}" data-id="${esc(id)}" data-part="${row.i}" value="${esc(row.value === '' ? '' : fmt(row.value))}" placeholder="${esc(row.hint || '0')}" enterkeyhint="done"></label>` : '';
  return `<li><div class="part"><span>${esc(row.text)}</span>${value}</div>${row.note ? `<small>${esc(row.note)}</small>` : ''}${input}</li>`;
}

function rateHtml(week, id) {
  const rating = db.logs[keyOf(week, id)]?.rating;
  return `<div class="rate" role="group" aria-label="${esc(t('rate'))}">${['green', 'yellow', 'red'].map(c =>
    `<button data-act="rate" data-week="${week}" data-id="${esc(id)}" data-color="${c}" data-tone="${c}" aria-pressed="${rating === c}" title="${esc(t(c))}" aria-label="${esc(t(c))}">${MARK[c]}</button>`).join('')}</div>`;
}

function cellCard({week, id, title, variant, subs = [], prescription, lift, sheetKg}) {
  const log = db.logs[keyOf(week, id)] ?? {};
  let body = '';
  if (prescription.kind === 'test') {
    body = `<li><div class="part"><span>${t('test')}</span></div><label class="weight"><span>${t('test.result')}</span><input inputmode="decimal" data-act="weight" data-week="${week}" data-id="${esc(id)}" data-part="0" value="${esc(log.weights?.[0] ?? '')}" placeholder="0"></label>${lift && log.weights?.[0] ? `<button class="ghost" data-act="use-max" data-lift="${lift}" data-kg="${log.weights[0]}">${t('test.use')}</button>` : ''}</li>`;
  } else if (prescription.kind === 'total') {
    body = `<li><div class="part"><span>${t('total', {a: prescription.totalReps[0], b: prescription.totalReps[1]})}</span></div></li>`;
  } else if (prescription.kind === 'prescription') {
    body = partRows({week, id, parts: prescription.parts, lift, sheetKg}).map(r => rowHtml(r, week, id)).join('');
  } else return '';
  const reason = log.rating === 'yellow' && (log.reason || log.note)
    ? `<p class="reason" data-tone="yellow">${log.reason ? `<b>${t('reason.' + log.reason)}</b> ` : ''}${esc(log.note ?? '')}</p>` : '';
  return `<section class="cell" data-tone="${log.rating ?? ''}"><header><div><h3 translate="no">${esc(title)}</h3>${variant ? `<small translate="no">${esc(variant)}</small>` : ''}${subs.map(s => `<small translate="no">${esc(s)}</small>`).join('')}</div>${rateHtml(week, id)}</header><ul class="parts">${body}</ul>${reason}</section>`;
}

// ---------- views ----------
function weekChips(program) {
  const scores = weeklyScores(program, db.logs);
  return `<div class="chips weeks" role="tablist" aria-label="${esc(t('week'))}">${scores.map(s =>
    `<button role="tab" data-act="week" data-week="${s.n}" aria-selected="${db.view.week === s.n}" data-tone="${tone(s.score) ?? ''}"><span>${s.n}</span>${s.test ? '<small>T</small>' : ''}</button>`).join('')}</div>`;
}

function sessionHtml(session, day, week) {
  const cells = week.cells, shown = new Set(), parts = [];
  const add = (slot, extra = {}) => {
    const cell = cells[slot];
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
      subs.push(item.kgWritten != null ? `${item.name} · ${t('sheet', {kg: fmt(item.kgWritten)})}` : item.name);
      grouped.set(item.slot, subs);
    } else if (item.kind === 'own') {
      parts.push(cellCard({week: week.n, id: `item:${day.key}:${session.label}:${index}`, title: item.name, prescription: item.prescription, sheetKg: item.kgWritten}));
    } else if (item.kind === 'bare' && item.name) {
      parts.push(`<section class="cell"><header><div><h3 translate="no">${esc(item.name)}</h3></div></header></section>`);
    }
  });
  for (const [slot, subs] of grouped) add(slot, {subs});
  return `<div class="session"><h2>${t(session.label)}${session.label === 'unico' ? '' : ''}</h2>${parts.join('')}</div>`;
}

function workView() {
  const program = db.program;
  const week = program.weeks.find(w => w.n === db.view.week) ?? program.weeks[0];
  const day = program.days.find(d => d.key === db.view.day) ?? program.days[0];
  const dayChips = `<div class="chips days" role="tablist">${program.days.map(d =>
    `<button role="tab" data-act="day" data-day="${d.key}" aria-selected="${d.key === day.key}">${t(d.key + '.s')}</button>`).join('')}</div>`;
  const sessions = day?.sessions.map(s => sessionHtml(s, day, week)).join('') || `<p>${t('day.none')}</p>`;
  return `<div class="picker"><h1>${t('week')} ${week.n}${week.test ? ` · ${t('test')}` : ''}</h1>${weekChips(program)}${dayChips}</div>${sessions}`;
}

function progressView() {
  const program = db.program, scores = weeklyScores(program, db.logs), sig = signal(scores);
  const counts = {green: 0, yellow: 0, red: 0};
  for (const s of scores) for (const c of Object.keys(counts)) counts[c] += s.counts[c];
  if (!counts.green && !counts.yellow && !counts.red) return `<h1>${t('nav.progress')}</h1><section><p>${t('p.empty')}</p></section>`;
  const signalCard = `<section class="signal" data-state="${sig.state}"><small>${t('p.signal')}</small><h2>${t('p.' + sig.state)}</h2>${sig.state === 'insufficient' ? `<p>${t('p.insufficient')}</p>` : `<p>${t('p.basis', {weeks: sig.weeks.join(', '), avg: fmt(sig.average)})}</p>`}<p class="foot">${t('p.note')}</p></section>`;
  const bars = scores.map(s => `<button data-act="goto-week" data-week="${s.n}" class="bar" data-tone="${tone(s.score) ?? ''}" data-test="${s.test}" title="${esc(t('week'))} ${s.n}${s.score != null ? ': ' + fmt(s.score) : ''}"><i style="height:${s.score == null ? 0 : Math.max(6, s.score / 2 * 100)}%"></i><span>${s.n}</span></button>`).join('');
  const slots = program.slots;
  const grid = `<div class="grid-scroll"><table class="heat"><thead><tr><th></th>${slots.map(s => `<th translate="no">${esc(s.key.replace(/^(\w{3})\w*\s*/, '$1 '))}</th>`).join('')}</tr></thead><tbody>${program.weeks.map(w =>
    `<tr><th>${w.n}${w.test ? 'T' : ''}</th>${slots.map(s => {
      const rating = db.logs[keyOf(w.n, s.key)]?.rating, has = w.cells[s.key]?.prescription.kind && w.cells[s.key].prescription.kind !== 'empty';
      return `<td>${has ? `<button data-act="goto" data-week="${w.n}" data-slot="${esc(s.key)}" data-tone="${rating ?? ''}" aria-label="${esc(s.key)} ${w.n}${rating ? ' - ' + t(rating) : ''}">${rating ? MARK[rating] : ''}</button>` : ''}</td>`;
    }).join('')}</tr>`).join('')}</tbody></table></div>`;
  const reasons = Object.entries(reasonCounts(db.logs)).sort((a, b) => b[1] - a[1]);
  return `<h1>${t('nav.progress')}</h1>${signalCard}
    <section><h2>${t('p.weekly')}</h2><div class="bars">${bars}</div><small>${t('p.counts', {g: counts.green, y: counts.yellow, r: counts.red})}</small></section>
    <section><h2>${t('p.grid')}</h2>${grid}</section>
    ${reasons.length ? `<section><h2>${t('p.reasons')}</h2>${reasons.map(([r, n]) => `<div class="line"><span>${t('reason.' + r)}</span><b>${n}</b></div>`).join('')}</section>` : ''}`;
}

function profileView() {
  const maxes = LIFTS.map(l => `<label>${t(l)}<input inputmode="decimal" data-act="max" data-lift="${l}" value="${db.maxes?.[l] ? fmt(db.maxes[l].kg) : ''}" placeholder="0"></label>`).join('');
  const seg = (items, current, act) => `<div class="modes">${items.map(([v, label]) => `<button data-act="${act}" data-value="${v}" aria-pressed="${current === v}">${label}</button>`).join('')}</div>`;
  return `<h1>${t('pr.title')}</h1>
    <section><h2>${t('pr.look')}</h2><p>${t('pr.language')}</p>${seg([['it', 'Italiano'], ['en', 'English']], getLang(), 'lang')}
      <p>${t('pr.theme')}</p>${seg(['system', 'light', 'dark'].map(v => [v, t('theme.' + v)]), db.settings.theme, 'theme')}</section>
    <section><h2>${t('pr.maxes')}</h2><div class="fields">${maxes}</div>
      <label>${t('pr.step')}<input inputmode="decimal" data-act="step" value="${fmt(db.settings.step)}"></label><p>${t('pr.maxesNote')}</p></section>
    <section><h2>${t('pr.data')}</h2><button data-act="export">${t('pr.export')}</button><button data-act="restore">${t('pr.import')}</button><button data-act="replace">${t('pr.replace')}</button>
      <button class="danger" data-act="reset">${t('pr.reset')}</button><p>${t('pr.backupNote')}</p><p id="status"></p></section>`;
}

function welcomeView() {
  return `<section class="hero welcome"><small>Easy Gym</small><h1>${t('welcome.title')}</h1><p>${t('welcome.text')}</p>
    <button class="primary" data-act="import">${t('welcome.import')}</button><button data-act="restore">${t('welcome.restore')}</button><small>${t('welcome.pdf')}</small></section>`;
}

function reviewView() {
  const {program, fileName} = pending;
  const colored = program.weeks.reduce((n, w) => n + Object.values(w.cells).filter(c => c.rating).length, 0);
  const questions = program.questions.map(q => `<li>${esc(t('q.bare-lift', {title: q.title, day: t(q.day), session: t(q.session), pick: q.pick}))}</li>`).join('');
  const warn = a => a.code === 'cell-warning' ? t('w.' + a.warning.code, a.warning) : t('a.' + a.code, a);
  const warnings = program.anomalies.map(a => `<li>${a.week ? `${t('week')} ${a.week}, ${esc(a.slot)}: ` : ''}${esc(warn(a))}</li>`).join('');
  const days = program.days.map(d => `<div class="line"><span>${t(d.key)}</span><small>${d.sessions.map(s => `${t(s.label)}: ${esc(s.slot ?? s.title)}`).join(' · ')}</small></div>`).join('');
  return `<h1>${t('review.title')}</h1>
    <section><h2 translate="no">${esc(fileName)}</h2><p>${t('review.summary', {n: program.weeks.length, b: program.blocks})}</p></section>
    <section><h2>${t('review.maxes')}</h2><div class="fields">${LIFTS.map(l => `<label>${t(l)}<input inputmode="decimal" data-review-max="${l}" value="${program.maxes[l] ? fmt(program.maxes[l].value) : ''}" placeholder="0"></label>`).join('')}</div><p>${t('review.maxesNote')}</p></section>
    <section><h2>${t('review.days')}</h2>${days}</section>
    ${questions ? `<section class="attention"><h2>${t('review.questions')}</h2><ul class="plain">${questions}</ul></section>` : ''}
    ${colored ? `<section><p>${t('review.colors', {n: colored})}</p><label class="check"><input type="checkbox" id="import-colors" checked>${t('review.importColors')}</label></section>` : ''}
    ${warnings ? `<details><summary>${t('review.warnings', {n: program.anomalies.length})}</summary><ul class="plain">${warnings}</ul></details>` : ''}
    <button class="primary" data-act="confirm-import">${t('review.confirm')}</button><button data-act="cancel-import">${t('review.cancel')}</button>`;
}

const NAV_ICONS = {
  work: 'M3 9v6M6 6v12M18 6v12M21 9v6M6 12h12',
  progress: 'M4 20V12M12 20V4M20 20V9',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0'
};

function render() {
  applyLook();
  setLangButtons();
  const hasProgram = Boolean(db.program);
  const view = page === 'review' && pending ? 'review' : !hasProgram ? 'welcome' : page === 'review' ? 'work' : page;
  main.dataset.page = view;
  $('nav').hidden = !hasProgram || view === 'review';
  $('nav').innerHTML = ['work', 'progress', 'profile'].map(k => `<button data-act="page" data-page="${k}" class="${view === k ? 'selected' : ''}" aria-label="${esc(t('nav.' + k))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${NAV_ICONS[k]}"/></svg>${t('nav.' + k)}</button>`).join('');
  main.innerHTML = {welcome: welcomeView, review: reviewView, work: workView, progress: progressView, profile: profileView}[view]();
  if (view === 'profile') refreshStatus();
  $('[aria-selected="true"][data-act="week"]')?.scrollIntoView({inline: 'center', block: 'nearest'});
}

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
  setPage(tab, {push: history.state?.page === 'work' || history.state?.page === 'welcome'});
}
addEventListener('popstate', ({state}) => {
  modal.open && modal.close();
  page = state?.page ?? 'work';
  if (page === 'review' && !pending) page = 'work';
  render();
});

// ---------- import ----------
async function readSheet(file) {
  try {
    const program = buildProgram(await extractDocx(new Uint8Array(await file.arrayBuffer()), inflateRaw));
    if (!program.weeks.length) return toast(t('err.empty'));
    pending = {program, fileName: file.name};
    setPage('review', {push: true});
  } catch (error) { toast(t(error.message === 'no-decompression' ? 'err.browser' : 'err.file')); }
}

function buildLogs(program, withColors) {
  const logs = {};
  for (const w of program.weeks) for (const c of Object.values(w.cells)) {
    const entry = {}, weights = {};
    if (withColors && c.rating) { entry.rating = c.rating; entry.source = 'import'; }
    (c.prescription.parts ?? []).forEach((p, i) => { if (p.weightKg != null && p.percent == null && p.relPercent == null) weights[i] = p.weightKg; });
    if (Object.keys(weights).length) entry.weights = weights;
    if (Object.keys(entry).length) logs[keyOf(w.n, c.slot)] = entry;
  }
  return logs;
}

async function confirmImport() {
  const {program, fileName} = pending;
  const maxes = {};
  for (const l of LIFTS) {
    const kg = Number(document.querySelector(`[data-review-max="${l}"]`).value.replace(',', '.'));
    if (kg > 0) maxes[l] = {kg, source: 'sheet', date: new Date().toISOString().slice(0, 10)};
  }
  const logs = buildLogs(program, $('#import-colors')?.checked ?? false);
  const lastRated = Math.max(0, ...Object.entries(logs).filter(([, v]) => v.rating).map(([k]) => Number(k.split('|')[0])));
  const week = Math.min(lastRated + 1, program.weeks.at(-1).n);
  const {questions, anomalies, ...stored} = program;
  const ok = await update(d => {
    d.program = {...stored, name: fileName, importedAt: new Date().toISOString()};
    d.maxes = maxes; d.logs = logs; d.view = {week, day: program.days[0]?.key ?? null};
  }, {redraw: false});
  if (!ok) return;
  pending = null;
  setPage('work');
}

// ---------- rating dialog ----------
function openReason(week, id) {
  const log = db.logs[keyOf(week, id)] ?? {};
  modal.innerHTML = `<div class="line"><h2>${t('reason.title')}</h2><button data-act="close">${t('close')}</button></div>
    <div class="reasons">${REASONS.map(r => `<button data-act="reason" data-value="${r}" aria-pressed="${log.reason === r}">${t('reason.' + r)}</button>`).join('')}</div>
    <label>${t('note')}<textarea id="note" rows="3">${esc(log.note ?? '')}</textarea></label>
    <button class="primary" data-act="save-reason" data-week="${week}" data-id="${esc(id)}">${t('save')}</button><button data-act="close">${t('skip')}</button>`;
  modal.showModal();
}

async function rate(week, id, color) {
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
  else if (act === 'close') modal.close();
  else if (act === 'reason') { modal.querySelectorAll('[data-act="reason"]').forEach(b => b.setAttribute('aria-pressed', String(b === el && b.getAttribute('aria-pressed') !== 'true'))); }
  else if (act === 'save-reason') {
    const picked = modal.querySelector('[data-act="reason"][aria-pressed="true"]')?.dataset.value, note = $('#note').value.trim();
    modal.close();
    update(d => { const log = d.logs[keyOf(Number(week), id)]; if (!log) return; if (picked) log.reason = picked; else delete log.reason; if (note) log.note = note; else delete log.note; });
  }
  else if (act === 'goto-week') { await update(d => { d.view.week = Number(week); }, {redraw: false}); openTab('work'); }
  else if (act === 'goto') {
    const target = db.program.days.find(d => d.sessions.some(s => s.slot === el.dataset.slot || s.items.some(i => i.slot === el.dataset.slot)));
    await update(d => { d.view.week = Number(week); if (target) d.view.day = target.key; }, {redraw: false});
    openTab('work');
  }
  else if (act === 'use-max') { const kg = Number(el.dataset.kg); update(d => { d.maxes[lift] = {kg, source: 'test', date: new Date().toISOString().slice(0, 10)}; }).then(() => toast(t('test.used'))); }
  else if (act === 'lang') { setLang(value); update(d => { d.settings.lang = value; }); }
  else if (act === 'theme') update(d => { d.settings.theme = value; });
  else if (act === 'import') $('#file').click();
  else if (act === 'restore') $('#backup').click();
  else if (act === 'replace') { if (confirm(t('confirm.replace'))) $('#file').click(); }
  else if (act === 'export') {
    const a = document.createElement('a');
    a.download = `Easy-Gym-${new Date().toISOString().slice(0, 10)}.json`;
    a.href = URL.createObjectURL(new Blob([JSON.stringify(db)], {type: 'application/json'}));
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  else if (act === 'reset') { if (confirm(t('confirm.reset'))) { await update(d => Object.assign(d, emptyArchive(), {settings: d.settings}), {redraw: false}); setPage('work'); } }
  else if (act === 'confirm-import') confirmImport();
  else if (act === 'cancel-import') { pending = null; history.back(); }
});

document.addEventListener('change', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const {act, week, id, part, lift} = el.dataset;
  if (act === 'weight') {
    const kg = parseKg(el.value);
    update(d => {
      const k = keyOf(Number(week), id), log = d.logs[k] ?? (d.logs[k] = {});
      log.weights = {...log.weights};
      if (kg == null) delete log.weights[part]; else log.weights[part] = kg;
      if (!Object.keys(log.weights).length) delete log.weights;
      if (!Object.keys(log).length) delete d.logs[k];
    });
  } else if (act === 'max') {
    const kg = parseKg(el.value);
    update(d => { d.maxes = {...d.maxes}; if (kg) d.maxes[lift] = {kg, source: 'manual', date: new Date().toISOString().slice(0, 10)}; else delete d.maxes[lift]; });
  } else if (act === 'step') {
    const step = parseKg(el.value);
    if (step) update(d => { d.settings.step = step; });
  }
});

$('#file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) readSheet(f); };
$('#backup').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const data = validate(JSON.parse(await f.text()));
    if (db.program && !confirm(t('confirm.restore'))) return;
    await update(d => Object.assign(d, data), {redraw: false});
    setLang(db.settings.lang ?? getLang());
    setPage('work');
  } catch { toast(t('err.backup')); }
};
document.querySelectorAll('#lang button').forEach(b => { b.onclick = () => { setLang(b.dataset.value); update(d => { d.settings.lang = b.dataset.value; }); }; });

// ---------- start ----------
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(() => { offline = true; refreshStatus(); }).catch(() => {});
history.scrollRestoration = 'manual';
try { db = await load(); } catch { toast(t('err.save')); }
setLang(db.settings.lang ?? (navigator.language?.startsWith('en') ? 'en' : 'it'));
page = history.state?.page ?? 'work';
if (!history.state) history.replaceState({page}, '');
if (page === 'review') page = 'work';
render();
