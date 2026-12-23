import test from 'node:test';
import assert from 'node:assert/strict';
import {validate, emptyArchive, facade, makePlan} from '../docs/store.js';

const program = {weeks: [{n: 1, cells: {}}], days: [{key: 'LUNEDI', sessions: []}], slots: []};

test('a v1 archive becomes a v2 archive with one active plan', () => {
  const v1 = {version: 1, settings: {lang: 'it'}, maxes: {squat: {kg: 200}}, program: {...program, name: 'Scheda.docx', importedAt: '2026-01-02T00:00:00.000Z'}, logs: {'1|SQUAT 1': {rating: 'green'}}, view: {week: 1, day: 'LUNEDI'}};
  const v2 = validate(v1);
  assert.equal(v2.version, 2);
  assert.equal(v2.plans.length, 1);
  assert.equal(v2.activeId, v2.plans[0].id);
  assert.equal(v2.plans[0].logs['1|SQUAT 1'].rating, 'green');
  assert.equal(v2.plans[0].createdAt, '2026-01-02T00:00:00.000Z');
  assert.equal(v2.settings.accent, 'cyan');
  assert.equal(v2.settings.design, 'glass');
});

test('an empty v1 archive has no plans', () => {
  const v2 = validate({version: 1, settings: {}, program: null, logs: {}});
  assert.deepEqual([v2.plans.length, v2.activeId], [0, null]);
});

test('invalid archives are rejected', () => {
  assert.throws(() => validate({version: 2}), /invalid-archive/);
  assert.throws(() => validate({version: 3, settings: {}, plans: []}), /invalid-archive/);
  const plan = makePlan({name: 'x', program});
  assert.throws(() => validate({...emptyArchive(), plans: [plan, plan]}), /invalid-archive/);
  assert.throws(() => validate({...emptyArchive(), plans: [{...plan, logs: {bad: {}}}]}), /invalid-archive/);
});

test('the facade reads and writes the active plan', () => {
  const raw = emptyArchive();
  const a = makePlan({name: 'A', program}), b = makePlan({name: 'B', program});
  raw.plans.push(a, b); raw.activeId = a.id;
  const d = facade(raw);
  d.logs['1|X'] = {rating: 'red'};
  d.view = {week: 3, day: null};
  assert.equal(a.logs['1|X'].rating, 'red');
  assert.equal(a.view.week, 3);
  raw.activeId = b.id;
  assert.deepEqual(facade(raw).logs, {});
  raw.activeId = null;
  assert.equal(facade(raw).program, null);
});

test('a v1 archive without settings still migrates', () => {
  const v2 = validate({version: 1, program: {...program, name: 'X'}, logs: {}});
  assert.equal(v2.plans.length, 1);
  assert.equal(v2.settings.lang, null);
});

test('malformed or hostile backups are rejected', () => {
  const plan = makePlan({name: 'x', program});
  const wrap = patch => ({...emptyArchive(), plans: [{...plan, ...patch}], activeId: plan.id});
  const bad = [
    wrap({program: {...program, days: undefined}}),
    wrap({program: {...program, weeks: []}}),
    wrap({program: {...program, weeks: [{n: '1', cells: {}}]}}),
    wrap({program: {...program, days: [{key: '"><img src=x>', sessions: []}]}}),
    wrap({logs: null}),
    wrap({kind: '<b>'}),
    wrap({updatedAt: undefined}),
    wrap({logs: {'1|X': {rating: 'green', reason: '<script>'}}}),
    wrap({logs: {'1|X': {weights: {0: 'abc'}}}}),
    {...emptyArchive(), settings: {step: -1}}
  ];
  bad.forEach((archive, i) => assert.throws(() => validate(archive), /invalid-archive/, `case ${i}`));
});

test('a valid backup passes and keeps its plans', () => {
  const plan = makePlan({name: 'ok', program});
  const result = validate({...emptyArchive(), plans: [plan], activeId: plan.id});
  assert.equal(result.activeId, plan.id);
});
