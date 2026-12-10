// v3.15.1 (Code-Review): Notizfeld mit maxlength, Export/Import im Probetraining gesperrt, Export ohne Warnung.
//   node tests/browser/check-v3151.mjs
import { launch, startServer, checker } from './lib.mjs';

const { url, close } = await startServer();
const browser = await launch();
const { ok, done } = checker();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(url + '/#/settings/backup');
await page.waitForSelector('h1');

// Export im Normalbetrieb: kein Fehler-Toast (Download-Weg, da Chromium ohne Teilen-Menü)
const dl = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
await page.getByRole('button', { name: 'Exportieren' }).click();
ok(!!(await dl), 'Export startet einen Download');
await page.waitForTimeout(300);
ok(!(await page.locator('#toast.error.show').count()), 'Export ohne Warnung');

// Probetraining: Export gesperrt
await page.evaluate(async () => { const t = await import('./js/tour-view.js'); t.startTrial(); });
await page.waitForTimeout(800);
const inSandbox = await page.evaluate(async () => (await import('./js/store.js')).inSandbox());
ok(inSandbox, 'Probetraining läuft (Sandbox)');
await page.evaluate(() => { location.hash = '#/settings/backup'; });
await page.waitForTimeout(500);
const dl2 = page.waitForEvent('download', { timeout: 1500 }).catch(() => null);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Exportieren')?.click());
ok(!(await dl2), 'kein Download im Probetraining');
ok(/Probetrainings nicht möglich/.test(await page.locator('#toast').innerText()), 'Hinweis im Probetraining');
await page.evaluate(async () => { (await import('./js/tour-view.js')).endTrial(false); });
await page.waitForTimeout(500);

// Notizfeld: maxlength 2000
await page.evaluate(() => { location.hash = '#/exercises'; });
await page.waitForTimeout(400);
const max = await page.evaluate(async () => { const m = await import('./js/model.js'); return m.MAX_NOTE_CHARS; });
ok(max === 2000, 'MAX_NOTE_CHARS = 2000');
ok(!errors.length, 'keine Konsolenfehler ' + errors.join(' | '));
await browser.close(); close();
done();
