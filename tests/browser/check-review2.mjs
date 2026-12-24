// Zweites Code-Review (24.12.2026): Erscheinung nach dem Import, Einstellungen vollständig, Mini-Satz mit Unterstützung.
//   node tests/browser/check-review2.mjs
import { launch, startServer, checker } from './lib.mjs';

const { url, close } = await startServer();
const browser = await launch();
const { ok, done } = checker();
const page = await browser.newPage({ viewport: { width: 320, height: 740 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('dialog', (d) => d.accept());
const go = async (hash) => { await page.evaluate((x) => { location.hash = x; }, hash); await page.waitForTimeout(250); };
await page.goto(url + '/#/settings');
await page.waitForSelector('.cfg-list');

// Alle Unterseiten erreichbar, „Einstellungen“ führt zurück
const subs = await page.locator('a.cfg-link').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
ok(subs.length === 7, `7 Unterseiten verlinkt (${subs.length})`);
for (const s of subs) {
  await page.locator(`a[href="${s}"]`).click(); await page.waitForTimeout(150);
  const wide = await page.evaluate(() => { const v = document.getElementById('view'); return v.scrollWidth > v.clientWidth; });
  const title = await page.locator('#view h1').innerText();
  await page.locator('.cfg-back').click(); await page.waitForTimeout(150);
  ok(title !== 'Einstellungen' && !wide && await page.locator('#view h1').innerText() === 'Einstellungen', `${title}: öffnet, passt auf 320 px, zurück geht`);
}

// Import mit heller Erscheinung wirkt sofort
await go('#/settings/backup');
const text = await page.evaluate(async () => { const b = (await import('./js/backup.js')).buildBackup(); b.data.settings.appearance = 'light'; return JSON.stringify(b); });
await page.locator('input[type=file]').setInputFiles({ name: 'test.json', mimeType: 'application/json', buffer: Buffer.from(text) });
await page.waitForTimeout(400);
ok(await page.evaluate(() => document.documentElement.getAttribute('data-theme')) === 'light', 'Import: helle Erscheinung sofort sichtbar');

// Körpergewicht mit Unterstützung: „+ Rest-Pause“ und negatives Gewicht im Mini-Satz
await page.evaluate(async () => {
  const lib = await import('./js/exercises.js'); const S = await import('./js/session.js'); const M = await import('./js/model.js');
  const ex = lib.saveExercise(M.createExercise({ name: 'Klimmzug Test', kind: 'bodyweight', muscles: { primary: ['lats'], secondary: [] } })).exercise;
  S.startEmpty(); S.addEntry(ex.id);
  const en = S.activeSession().entries[0];
  S.updateSet(en.id, en.sets[0].id, { weightKg: -20, reps: 8 });
});
await go('#/');
await page.locator('.qbtn', { hasText: 'Rest-Pause' }).click(); await page.waitForTimeout(200);
const w = page.getByLabel('Mini-Satz 1 Zusatzgewicht in kg');
ok(await w.count() === 1 && await w.inputValue() === '-20', 'Mini-Satz übernimmt −20 kg');
await w.fill('-30'); await page.getByLabel('Mini-Satz 1 Wiederholungen').fill('4'); await page.getByLabel('Mini-Satz 1 Wiederholungen').blur();
const drops = await page.evaluate(async () => (await import('./js/session.js')).activeSession().entries[0].sets[0].drops);
ok(JSON.stringify(drops) === '[{"weightKg":-30,"reps":4}]', `Mini-Satz gespeichert (${JSON.stringify(drops)})`);

ok(!errors.length, 'keine Konsolenfehler ' + errors.join(' | '));
await browser.close(); close();
done();
