// Ansichten: Einstellungen (Backup, Standard-Pause, Info); die Tabs Training, Pläne und Übungen kommen aus eigenen Modulen.
import { cycleSettingsCard } from './cycle-view.js';
import { h, nowISO } from './util.js';
import { APP_VERSION } from './version.js';
import { CHANNEL, BETA_VERSION } from './channel.js';
import { openDataInfo, lastBackupText } from './privacy-info.js';
import * as store from './store.js';
import * as backup from './backup.js';
import { toast } from './ui.js';
import { icon } from './icons.js';
import { stepper, switchInput } from './controls.js';
import { stepRest, formatDuration, warmupRest } from './rest.js';
import { wakeLockSupported } from './device.js';
import { BAR_KG_MIN, BAR_KG_MAX } from './model.js';
import { fmtNum } from './input.js';
import { gearPicker } from './gear-view.js';
import { openGlossary } from './glossary.js';
import { startTour, startTrial, resetTips } from './tour-view.js';
import { APPEARANCES, appearanceOf, applyTheme } from './theme.js';

export { trainingView } from './training-view.js';


export { plansView } from './plans-view.js';

export { exercisesView } from './exercises-view.js';

export { progressView } from './progress-view.js';

async function exportBackup() {
  // v3.15.1 (Code-Review): Im Probetraining liegen nur Beispieldaten im Arbeitsspeicher – kein Export, kein Import.
  if (store.inSandbox()) { toast('Während des Probetrainings nicht möglich.', { error: true }); return; }
  const payload = backup.buildBackup();
  const problem = backup.restoreProblem(payload);
  const text = JSON.stringify(payload, null, 2);
  const name = backup.backupFilename();
  const file = new File([text], name, { type: 'application/json' });

  // Auf dem iPhone ist das Teilen-Menü der zuverlässigste Weg, die Datei zu sichern.
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      markBackup();
      doneToast('Backup bereit.', problem);
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  markBackup();
  doneToast('Backup heruntergeladen.', problem);
}

// v3.15.1: Warnung statt stiller Fehlschlag, wenn das Backup beim Einspielen abgelehnt würde.
function doneToast(text, problem) {
  if (!problem) { toast(text); return; }
  toast(`${text} Achtung: Es ließe sich so nicht einspielen (${problem}). Bitte die genannte Stelle kürzen oder korrigieren und neu exportieren.`, { error: true });
}

// v3.14.0: Zeitpunkt des letzten Exports merken (nur Anzeige in der Backup-Karte; keine Erinnerung, kein Zähler).
let afterBackup = null;
function markBackup() {
  store.set('settings', { ...store.get('settings'), lastBackupAt: nowISO() });
  afterBackup?.();
}

async function importBackup(file, rerender) {
  if (!file) return;
  if (store.inSandbox()) { toast('Während des Probetrainings nicht möglich.', { error: true }); return; }
  if (file.size > backup.MAX_BACKUP_BYTES) { toast('Datei ist zu groß für ein Backup (über 20 MB).', { error: true }); return; }
  const result = backup.parseBackupText(await file.text());
  if (!result.ok) {
    toast(result.errors[0], { error: true });
    return;
  }
  const s = result.summary;
  const when = s.exportedAt ? new Date(s.exportedAt).toLocaleString('de-DE') : 'unbekannt';
  const ok = confirm(
    `Backup vom ${when} einspielen?\n\n${s.exercises} Übungen, ${s.groups} Gruppen, ${s.plans} Pläne, ${s.sessions} Trainings, ${s.routines} eigene Routinen.\n\n` +
      'Achtung: Alle aktuellen Daten in der App werden ersetzt.'
  );
  if (!ok) return;
  if (backup.applyBackup(result)) {
    applyTheme(appearanceOf(store.get('settings'))); // Hell/Dunkel aus dem Backup sofort zeigen, nicht erst nach dem Neuladen
    toast('Backup eingespielt.');
    rerender();
  } else {
    toast('Einspielen fehlgeschlagen, bisherige Daten bleiben erhalten.', { error: true });
  }
}


// v3.16.0 (Design-System, Variante C vom 10.12.2026): Einstellungen als Übersicht (gruppierte Liste mit Plaketten)
// und Unterseiten unter #/settings/<name>. Muster wie „Ich“ in The Tracker.
const SUBPAGES = {
  backup: 'Backup', pausen: 'Pausen', scheiben: 'Scheiben und Stange', equipment: 'Mein Equipment',
  anzeige: 'Anzeige', zyklus: 'Zyklus', hilfe: 'Hilfe und Rundgang'
};
const settingsSub = () => { const m = location.hash.match(/^#\/settings\/([a-z]+)$/); return m && SUBPAGES[m[1]] ? m[1] : null; };

// Bausteine der gruppierten Liste
const cfgT = (title, sub) => h('span', { class: 't' }, h('b', {}, title), sub ? h('small', {}, sub) : null);
const cfgBadge = (k, name) => h('span', { class: `cfg-badge k-${k}` }, icon(name, { size: 17 }));
const cfgChev = () => h('span', { class: 'cfg-chev' }, icon('chevron', { size: 15 }));
const cfgLink = ({ badge, title, sub, value = '', href, onClick, cls = '' }) => h(href ? 'a' : 'button',
  { class: `cfg-row cfg-link${badge ? ' has-b' : ''}${cls ? ` ${cls}` : ''}`, ...(href ? { href } : { type: 'button', onclick: onClick }) },
  badge ? cfgBadge(...badge) : null, cfgT(title, sub), h('span', { class: 'cfg-val' }, value, cfgChev()));
const cfgRow = ({ badge, title, sub, right }) => h(right && right.tagName === 'INPUT' ? 'label' : 'div', { class: `cfg-row${badge ? ' has-b' : ''}` },
  badge ? cfgBadge(...badge) : null, cfgT(title, sub), right);
const cfgList = (...rows) => h('div', { class: 'cfg-list' }, ...rows.flat().filter(Boolean));
const cfgSec = (title) => h('h3', { class: 'cfg-sec' }, title);
const cfgNote = (...c) => h('p', { class: 'cfg-note' }, ...c);
const backLink = () => h('a', { class: 'cfg-back', href: '#/settings' }, icon('chevron', { size: 16 }), 'Einstellungen');

function saveSetting(patch) {
  if (!store.set('settings', { ...store.get('settings'), ...patch })) { toast('Speichern fehlgeschlagen.', { error: true }); return false; }
  return true;
}

export function settingsView(rerender) {
  afterBackup = rerender;
  const sub = settingsSub();
  if (sub) return h('section', { class: 'cfg-page' }, backLink(), h('h1', {}, SUBPAGES[sub]), ...SUB_VIEWS[sub](rerender));
  const settings = store.get('settings');
  const gear = Array.isArray(settings.equipment) ? settings.equipment.length : 0;
  const cyc = store.get('cycle');
  return h('section', { class: 'cfg-page' },
    h('h1', {}, 'Einstellungen'),
    cfgList(cfgLink({ badge: ['blue', 'download'], title: 'Backup', href: '#/settings/backup', cls: 'backup-state-row',
      sub: `zuletzt gesichert: ${lastBackupText(settings.lastBackupAt)}` })),
    cfgList(
      cfgLink({ badge: ['orange', 'timer'], title: 'Pausen', href: '#/settings/pausen', value: `${formatDuration(settings.restSeconds)} · ${formatDuration(warmupRest(settings))}` }),
      cfgLink({ badge: ['indigo', 'plates'], title: 'Scheiben und Stange', href: '#/settings/scheiben', value: settings.plateMath !== false ? `${fmtNum(settings.barKg ?? 20)} kg` : 'aus' }),
      cfgLink({ badge: ['teal', 'exercises'], title: 'Mein Equipment', href: '#/settings/equipment', value: gear ? String(gear) : 'alle' }),
      cfgRow({ badge: ['green', 'phone'], title: 'Bildschirm anlassen', sub: wakeLockSupported() ? 'nur während eines Trainings' : 'auf diesem Gerät ohne Wirkung', right: onOffInput('Bildschirm anlassen', 'keepAwake', rerender) })),
    cfgList(
      cfgLink({ badge: ['grey', 'appearance'], title: 'Anzeige', href: '#/settings/anzeige', value: appearanceOf(settings) === 'light' ? 'Hell' : 'Dunkel' }),
      cfgLink({ badge: ['red', 'drop'], title: 'Zyklus', href: '#/settings/zyklus', value: cyc && cyc.enabled ? 'an' : 'aus' }),
      cfgLink({ badge: ['purple', 'help'], title: 'Hilfe und Rundgang', href: '#/settings/hilfe' })),
    cfgList(
      cfgLink({ badge: ['grey', 'shield'], title: 'Deine Daten', onClick: openDataInfo }),
      cfgRow({ badge: ['grey', 'info'], title: 'Version', right: h('span', { class: 'cfg-val' }, CHANNEL === 'beta' ? `Beta ${BETA_VERSION} (Stand ${APP_VERSION})` : APP_VERSION) })));
}

function onOffInput(label, key, rerender) {
  return switchInput(label, store.get('settings')[key] !== false, (v) => { saveSetting({ [key]: v }); rerender(); });
}

function restStepper(key, label, value) {
  return stepper({ value, format: formatDuration, label, small: true, onStep: (v, d) => {
    const next = stepRest(v, d);
    return saveSetting({ [key]: next }) ? next : null;
  } });
}

const segOf = (aria, options, current, pick) => h('div', { class: 'seg', role: 'radiogroup', 'aria-label': aria },
  options.map(([k, label]) => {
    const on = current === k;
    return h('button', { type: 'button', role: 'radio', class: on ? 'on' : '', 'aria-checked': String(on), onclick: () => { if (!on) pick(k); } }, label);
  }));

const SUB_VIEWS = {
  backup(rerender) {
    const settings = store.get('settings');
    const fileInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true,
      onchange: async (e) => { await importBackup(e.target.files[0], rerender); e.target.value = ''; } });
    return [cfgSec('Sichern'),
      cfgList(cfgLink({ badge: ['blue', 'download'], title: 'Exportieren', onClick: exportBackup }),
        cfgLink({ badge: ['grey', 'upload'], title: 'Importieren', onClick: () => fileInput.click() })),
      fileInput,
      cfgNote(h('span', { class: 'backup-state' }, `Nur auf diesem Gerät gespeichert · zuletzt gesichert: ${lastBackupText(settings.lastBackupAt)}`)),
      cfgNote('Die Backup-Datei enthält deine Trainings – nicht öffentlich teilen. Beim Import werden alle aktuellen Daten in der App ersetzt.')];
  },
  pausen() {
    const settings = store.get('settings');
    return [cfgSec('Standard'),
      cfgList(cfgRow({ title: 'Pause', sub: 'für Übungen ohne eigene Pause', right: restStepper('restSeconds', 'Standard-Pause', settings.restSeconds) }),
        cfgRow({ title: 'Aufwärm­pause', sub: 'nach jedem Aufwärmsatz', right: restStepper('warmupRestSeconds', 'Pause nach Aufwärmsatz', warmupRest(settings)) })),
      cfgNote('Der Timer läuft ohne Ton und ohne Alarm.')];
  },
  scheiben(rerender) {
    const settings = store.get('settings');
    return [cfgSec('Langhantel'),
      cfgList(cfgRow({ title: 'Scheiben pro Seite', right: onOffInput('Scheiben pro Seite', 'plateMath', rerender) }),
        settings.plateMath !== false ? cfgRow({ title: 'Stange', sub: 'Standard, pro Übung änderbar', right: stepper({
          value: settings.barKg ?? 20, format: (v) => `${fmtNum(v)} kg`, label: 'Standard-Stange', small: true,
          onStep: (v, d) => { const next = Math.max(BAR_KG_MIN, Math.min(BAR_KG_MAX, v + d * 2.5)); return saveSetting({ barKg: next }) ? next : null; }
        }) }) : null),
      cfgNote('Bei Langhantel-Übungen. Eingetragen wird das Gesamtgewicht.')];
  },
  equipment() {
    return [h('div', { class: 'card' }, gearPicker()),
      cfgNote('Grenzt den Startpool auf passende Übungen ein. Körpergewicht ohne Zubehör ist immer dabei. Bereits übernommene Übungen bleiben unverändert.')];
  },
  anzeige(rerender) {
    const settings = store.get('settings');
    return [cfgSec('Darstellung'),
      cfgList(h('div', { class: 'cfg-row cfg-segrow' }, cfgT('Erscheinung'),
        segOf('Erscheinung', APPEARANCES, appearanceOf(settings), (k) => { if (saveSetting({ appearance: k })) { applyTheme(k); rerender(); } })),
      h('div', { class: 'cfg-row cfg-segrow' }, cfgT('Figur'),
        segOf('Figur', [['male', 'Männlich'], ['female', 'Weiblich']], settings.figure || 'male', (k) => { if (saveSetting({ figure: k })) rerender(); })),
      cfgRow({ title: 'Hinweise anzeigen', right: onOffInput('Hinweise anzeigen', 'hints', rerender) }))];
  },
  zyklus(rerender) {
    return [cycleSettingsCard(rerender)];
  },
  hilfe() {
    return [cfgSec('Kennenlernen'),
      cfgList(cfgLink({ badge: ['blue', 'play'], title: 'Rundgang', onClick: () => startTour() }),
        cfgLink({ badge: ['green', 'workout'], title: 'Probetraining', onClick: () => startTrial() }),
        cfgLink({ badge: ['grey', 'book'], title: 'Begriffe', onClick: openGlossary })),
      cfgList(h('button', { type: 'button', class: 'cfg-row cfg-action', onclick: () => { resetTips(); toast('Tipps erscheinen wieder beim nächsten Besuch.'); } }, cfgT('Tipps zeigen')))];
  }
};

