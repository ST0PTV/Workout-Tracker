// v3.15.1 (Code-Review): Backups müssen sich wieder einspielen lassen; Einstellungen aus Backups werden bereinigt;
// im Probetraining kein Export/Import. Nur erfundene Testdaten.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MemoryStorage, runner } from './helpers.js';

globalThis.localStorage = new MemoryStorage();
const store = await import('../js/store.js');
const B = await import('../js/backup.js');
const M = await import('../js/model.js');
const lib = await import('../js/exercises.js');
const { test, done } = runner();

console.log('# v3.15.1');
store.init();
lib.addFromPool('plank');
const ex = () => store.get('exercises')[0];

test('Notiz: über MAX_NOTE_CHARS wird nicht gespeichert, bis zur Grenze schon', () => {
  assert.ok(M.MAX_NOTE_CHARS < B.MAX_TEXT_CHARS, 'Grenze liegt unter der Import-Grenze');
  const long = lib.saveExercise({ ...ex(), note: 'a'.repeat(M.MAX_NOTE_CHARS + 1) });
  assert.equal(long.ok, false); assert.match(long.errors[0], /zu lang/);
  assert.equal(ex().note, '', 'alte Notiz bleibt');
  assert.equal(lib.saveExercise({ ...ex(), note: 'a'.repeat(M.MAX_NOTE_CHARS) }).ok, true);
  assert.equal(B.restoreProblem(B.buildBackup()), null, 'Backup mit langer Notiz lässt sich einspielen');
  lib.saveExercise({ ...ex(), note: '' });
});

test('Notizfelder haben maxlength', () => {
  for (const f of ['../js/training-view.js', '../js/exercises-view.js']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    for (const line of src.split('\n').filter((l) => l.includes("h('textarea'"))) assert.match(line, /maxlength: String\(MAX_NOTE_CHARS\)/, f);
  }
});

test('restoreProblem meldet ein Backup, das der Import ablehnen würde', () => {
  const b = B.buildBackup();
  assert.equal(B.restoreProblem(b), null);
  const bad = JSON.parse(JSON.stringify(b)); bad.data.exercises[0].note = 'x'.repeat(B.MAX_TEXT_CHARS + 1);
  assert.match(B.restoreProblem(bad), /länger als/);
});

test('Import: Einstellungen mit falschem Typ fallen auf den Standard zurück, gültige bleiben', () => {
  const b = JSON.parse(JSON.stringify(B.buildBackup()));
  Object.assign(b.data.settings, { restSeconds: 'abc', warmupRestSeconds: 90, barKg: 1e9, figure: 'x', keepAwake: 'ja', equipment: 5, tutorial: [], lightWeek: 'gestern', lastBackupAt: 'nie', eigenes: 1 });
  const r = B.parseBackupText(JSON.stringify(b));
  assert.equal(r.ok, true);
  const s = r.backup.data.settings;
  assert.equal(s.restSeconds, M.DEFAULT_SETTINGS.restSeconds);
  assert.equal(s.warmupRestSeconds, 90);
  assert.equal(s.barKg, M.DEFAULT_SETTINGS.barKg);
  assert.equal(s.figure, 'male');
  assert.equal(s.keepAwake, true);
  assert.equal(s.equipment, null);
  assert.equal(s.tutorial, null);
  assert.equal(s.lightWeek, null);
  assert.equal(s.lastBackupAt, null);
  assert.equal(s.eigenes, 1, 'unbekannte Schlüssel bleiben');
  assert.deepEqual(M.normalizeSettings(M.DEFAULT_SETTINGS), M.DEFAULT_SETTINGS, 'Standard bleibt unverändert');
});

test('Probetraining: Export und Import brechen vor jeder Änderung ab', () => {
  const src = readFileSync(new URL('../js/views.js', import.meta.url), 'utf8');
  for (const fn of ['async function exportBackup', 'async function importBackup']) {
    const body = src.slice(src.indexOf(fn), src.indexOf(fn) + 400);
    assert.match(body, /store\.inSandbox\(\)/, fn);
  }
});

done();
