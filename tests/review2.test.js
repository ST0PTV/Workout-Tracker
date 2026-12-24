// Zweites Code-Review (24.12.2026): nachgestellte Fehler rund um Unterstützung, Backup, lange Notizen und Plan-Übernahme.
// Nur erfundene Testdaten.
import assert from 'node:assert/strict';
import { MemoryStorage, runner } from './helpers.js';

globalThis.localStorage = new MemoryStorage();
const store = await import('../js/store.js');
const S = await import('../js/session.js');
const lib = await import('../js/exercises.js');
const P = await import('../js/plans.js');
const B = await import('../js/backup.js');
const G = await import('../js/groups.js');
const M = await import('../js/model.js');
const { planChanges, applyChanges } = await import('../js/plan-sync.js');
const { applySuggestionChanges } = await import('../js/plan-changes.js');
const { test, done } = runner();

console.log('# Zweites Code-Review');
store.init();
const make = (name, over = {}) => lib.saveExercise(M.createExercise({ name, muscles: { primary: ['lats'], secondary: [] }, ...over })).exercise;
const byId = () => Object.fromEntries(store.get('exercises').map((e) => [e.id, e]));
const names = (plan) => plan.items.map((it) => byId()[it.exerciseId].name + (it.supersetNext ? '+' : ''));
const pull = make('Klimmzug Test', { kind: 'bodyweight' });

test('Rest-Pause und Drop mit Unterstützung (negatives Gewicht) lassen sich speichern und sichern', () => {
  S.startEmpty(); S.addEntry(pull.id);
  const en = S.activeSession().entries[0];
  const id = en.sets[0].id;
  assert.equal(S.completeSet(en.id, id, { weightKg: -20, reps: 8 }).ok, true);
  assert.deepEqual(S.quickStage(en.id, id, 'restpause').errors, []);
  assert.equal(S.updateStage(en.id, id, 0, { weightKg: -30, reps: 4 }).ok, true);
  assert.equal(S.updateStage(en.id, id, 0, { weightKg: -301, reps: 4 }).ok, false, 'Untergrenze gilt auch für Stufen');
  const r = S.finish();
  assert.equal(r.ok, true);
  assert.deepEqual(r.session.entries[0].sets[0].drops, [{ weightKg: -30, reps: 4 }]);
  assert.equal(B.restoreProblem(B.buildBackup()), null);
});

test('Typwechsel weg von Körpergewicht: mit Unterstützung im Verlauf gesperrt, sonst erlaubt', () => {
  const r = lib.saveExercise({ ...lib.getExercise(pull.id), kind: 'strength' });
  assert.equal(r.ok, false); assert.match(r.errors[0], /Unterstützung/);
  const free = make('Liegestütz Test', { kind: 'bodyweight' });
  assert.equal(lib.saveExercise({ ...free, kind: 'strength' }).ok, true);
  assert.equal(B.restoreProblem(B.buildBackup()), null);
  // Schon früher umgestellt: Die Meldung nennt die Übung, und Zurückstellen hilft.
  store.set('exercises', store.get('exercises').map((e) => (e.id === pull.id ? { ...e, kind: 'strength' } : e)));
  assert.match(B.restoreProblem(B.buildBackup()), /Klimmzug Test/);
  assert.equal(lib.saveExercise({ ...lib.getExercise(pull.id), defaultWorkSets: 4 }).ok, true, 'andere Änderungen bleiben möglich');
  assert.equal(lib.saveExercise({ ...lib.getExercise(pull.id), kind: 'bodyweight' }).ok, true);
  assert.equal(B.restoreProblem(B.buildBackup()), null);
});

test('Alte Notiz über 2000 Zeichen: Übung bleibt bearbeitbar, Notiz darf nur nicht wachsen', () => {
  const setNote = (note) => store.set('exercises', store.get('exercises').map((e) => (e.id === pull.id ? { ...e, note } : e)));
  const cur = () => lib.getExercise(pull.id);
  setNote('x'.repeat(3000));
  assert.equal(lib.saveExercise({ ...cur(), defaultWorkSets: 5 }).ok, true);
  assert.equal(cur().note.length, 3000, 'Notiz unverändert');
  assert.equal(lib.saveExercise({ ...cur(), note: 'x'.repeat(3001) }).ok, false);
  assert.equal(lib.saveExercise({ ...cur(), note: 'x'.repeat(2500) }).ok, true, 'schrittweise kürzen geht');
  setNote('x'.repeat(B.MAX_TEXT_CHARS + 1));
  assert.match(B.restoreProblem(B.buildBackup()), /Notiz der Übung „Klimmzug Test“ ist länger als 5000/);
  setNote('');
});

test('Plan-Übernahme: im Supersatz eingefügte Übung bleibt in der Gruppe', () => {
  const [a, b, x] = ['A', 'B', 'X'].map((n) => make(n));
  const plan = P.newPlan('Supersatz').plan;
  P.addExercises(plan.id, [a.id, b.id]);
  P.setLinkNext(plan.id, P.getPlan(plan.id).items[0].id, true);
  S.startFromPlan(plan.id);
  for (const en of S.activeSession().entries) S.completeSet(en.id, en.sets[0].id, { weightKg: 20, reps: 8 });
  assert.equal(S.swapEntry(S.activeSession().entries[0].id, x.id).mode, 'inserted');
  const ins = S.activeSession().entries[1];
  S.completeSet(ins.id, ins.sets[0].id, { weightKg: 20, reps: 8 });
  const ch = planChanges(S.finish().session, P.getPlan(plan.id), byId()).filter((c) => c.kind === 'add');
  assert.equal(P.applyPlanChanges(plan.id, ch).ok, true);
  assert.deepEqual(names(P.getPlan(plan.id)), ['A+', 'X+', 'B']);
});

test('Plan-Übernahme: Übung ohne Supersatz zerreißt die Gruppe nicht', () => {
  const items = [{ id: 'i1', exerciseId: 'a', supersetNext: true }, { id: 'i2', exerciseId: 'b' }, { id: 'i3', exerciseId: 'c' }];
  const add = (over) => applyChanges(items, [{ kind: 'add', exerciseId: 'x', sets: 3, afterItemId: 'i1', ...over }], (exerciseId, f) => ({ id: 'neu', exerciseId, ...f }));
  assert.deepEqual(add({}).map((it) => it.exerciseId), ['a', 'b', 'x', 'c']);
  const last = add({ afterItemId: 'i2', linked: true });
  assert.deepEqual(last.map((it) => [it.exerciseId, !!it.supersetNext]), [['a', true], ['b', true], ['x', false], ['c', false]]);
});

test('Plan-Analyse: Verschieben behält Tausch-Gruppe, Sätze und Pause, aber keine Kopplung', () => {
  const g = G.addGroup('Testgruppe').group;
  const from = P.newPlan('Von').plan; const to = P.newPlan('Nach').plan;
  const [a, b] = store.get('exercises').filter((e) => ['A', 'B'].includes(e.name));
  P.addExercises(from.id, [a.id, b.id]);
  const it = P.getPlan(from.id).items[0];
  P.setItemGroup(from.id, it.id, g.id); P.setTargetSets(from.id, it.id, 5); P.setItemRest(from.id, it.id, 90); P.setLinkNext(from.id, it.id, true);
  const r = applySuggestionChanges([{ type: 'move', planId: from.id, itemId: it.id, toPlanId: to.id, name: 'A' }]);
  assert.equal(r.ok, true);
  const moved = P.getPlan(to.id).items[0];
  assert.deepEqual([moved.groupId, moved.targetSets, moved.restSeconds, moved.supersetNext], [g.id, 5, 90, undefined]);
  assert.notEqual(moved.id, it.id);
  assert.equal(P.getPlan(from.id).items.length, 1);
});

done();
