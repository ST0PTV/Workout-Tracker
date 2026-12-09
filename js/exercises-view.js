// Übungen-Tab (Variante A + Pool aus B): Liste nach Körperregion, Suche, Filter,
// Plus-Button mit Auswahl Startpool/Eigene Übung, Editor, Info-Sheets zu Muskelgruppen und Quellen.
import { h } from './util.js';
import { MUSCLES, EXERCISE_KINDS, createExercise, BAR_KG_MIN, BAR_KG_MAX, MAX_NOTE_CHARS } from './model.js';
import { isPerSide, isBarbell } from './plates.js';
import { fmtNum } from './input.js';
import { POOL, EQUIPMENT, GEAR, CONFIDENCE, POOL_CHECKED_AT, poolEntry, poolRefsInLibrary, gearOf, ownedGear, fitsGear } from './pool.js';
import { gearPicker } from './gear-view.js';
import { MUSCLE_INFO, MUSCLE_INFO_CHECKED_AT } from './muscle-info.js';
import * as lib from './exercises.js';
import { openSheet } from './sheet.js';
import { toast } from './ui.js';
import { icon } from './icons.js';
import { groupField } from './group-view.js';
import { miniFigure } from './figure.js';
import { stepper } from './controls.js';
import { effectiveRest, stepRest, formatDuration } from './rest.js';
import * as store from './store.js';
import { progressPanel, hasHistory } from './progress-view.js';
import { animationCard, hasAnimation } from './anim-view.js';
import { isCompound } from './plan-analysis.js';
import { isTimed } from './timed.js';
import { warningsFor, warningSources, EVIDENCE, WARN_CHECKED_AT } from './warnings.js';
import { infoBody } from './info.js';
import { openGlossary } from './glossary.js';

const KIND_LABEL = { strength: 'Kraft', bodyweight: 'Körpergewicht', cardio: 'Cardio' };
const VERIF_LABEL = {
  verified: 'geprüft',
  'training-knowledge': 'Trainingswissen, nicht geprüft',
  user: 'eigene Angabe, nicht geprüft'
};
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('de-DE') : '');

// Zustand der Liste bleibt beim Neu-Rendern erhalten (nur im Speicher).
const state = { query: '', region: null, showArchived: false };

function infoButton(label, onClick) {
  return h('button', { class: 'info-btn', type: 'button', 'aria-label': label, onclick: (e) => { e.stopPropagation(); onClick(); } }, icon('info', { size: 18 }));
}

function regionChips(active, onPick) {
  return h('div', { class: 'chips', role: 'toolbar', 'aria-label': 'Nach Körperregion filtern' },
    h('button', { class: `chip${active ? '' : ' on'}`, type: 'button', 'aria-pressed': String(!active), onclick: () => onPick(null) }, 'Alle'),
    lib.FILTER_REGIONS.map((r) => h('button', { class: `chip${active === r.key ? ' on' : ''}`, type: 'button', 'aria-pressed': String(active === r.key), onclick: () => onPick(active === r.key ? null : r.key) }, r.label))
  );
}

function searchField(value, placeholder, onInput) {
  const input = h('input', { type: 'search', class: 'search-input', placeholder, value, 'aria-label': placeholder, autocomplete: 'off', enterkeyhint: 'search' });
  input.addEventListener('input', () => onInput(input.value));
  return h('label', { class: 'search' }, icon('search', { size: 18 }), input);
}

// ---------- Info: Muskelgruppen ----------

function sourceList(sources, numbered = null) {
  return h('ul', { class: 'sources' }, sources.map((s) =>
    h('li', {}, h('a', { href: s.url, target: '_blank', rel: 'noopener' },
      numbered?.has(s.url) ? h('b', { class: 'src-num' }, `[${numbered.get(s.url)}] `) : null, s.label), s.note ? h('span', { class: 'muted' }, ` – ${s.note}`) : null)));
}

// v2.34.0 (Variante B): „Worauf achten“ – belegte Hauptrisiken als Box oben im Info-Sheet.
// Ebene 1: je Hinweis eine Zeile mit Belegart und Nummer [n]; ausführlich in „Details und Quellen“.
// num: Map url → Nummer in der Quellenliste.
function warnBox(ref, num) {
  const ws = warningsFor(ref);
  if (!ws.length) return null;
  return h('div', { class: 'warn-box', role: 'note' },
    h('b', { class: 'wb-title' }, icon('warn', { size: 18 }), 'Worauf achten'),
    h('ul', { class: 'warn-list' }, ws.map((w) => h('li', {}, w.short, ' ',
      w.evidence.map((e) => h('span', { class: 'wtag' }, EVIDENCE[e])),
      h('sup', { class: 'muted' }, w.sources.map((s) => `[${num.get(s.url)}]`).join(''))))));
}

function warnDetails(ref) {
  const ws = warningsFor(ref);
  if (!ws.length) return null;
  return h('div', {}, h('h3', {}, 'Worauf achten – ausführlich'),
    h('ul', {}, ws.map((w) => h('li', {}, w.text))),
    h('p', { class: 'muted small' }, `Belegt ist das beschriebene Risiko; die Tipps sind Empfehlungen der App, kein Grenzwert. Bei Schmerzen abbrechen und abklären lassen. Hinweise geprüft am ${fmtDate(WARN_CHECKED_AT)}.`));
}

export function openMuscleInfo(key) {
  const info = MUSCLE_INFO[key];
  if (!info) return;
  openSheet(infoBody({
    lead: h('div', {}, h('p', {}, h('b', {}, 'Muskeln: '), info.includes), h('p', {}, h('b', {}, 'Lage: '), info.location)),
    short: info.functions.slice(0, 3),
    details: [info.functions.length > 3 ? h('ul', {}, info.functions.slice(3).map((f) => h('li', {}, f))) : null,
      h('p', { class: 'muted small' }, 'Eigene Zusammenfassung, kein medizinischer Rat.')],
    sources: info.sources, checked: MUSCLE_INFO_CHECKED_AT
  }), { title: MUSCLES[key] });
}

export function openMuscleOverview() {
  const body = h('div', {}, h('p', { class: 'muted small' }, 'Tippe auf eine Gruppe für Lage, Funktion und Quellen.'),
    lib.REGIONS.map((r) => h('div', {},
      h('div', { class: 'sec' }, r.label),
      h('div', { class: 'card list' }, r.muscles.map((m) =>
        h('button', { class: 'row', type: 'button', onclick: () => openMuscleInfo(m) },
          h('span', { class: 't' }, h('b', {}, MUSCLES[m]), h('small', {}, MUSCLE_INFO[m]?.includes || '')),
          h('span', { class: 'chev info-mark' }, icon('info', { size: 18 })))))
    )));
  openSheet(body, { title: 'Muskelgruppen', full: true });
}

// ---------- Info: Evidenz einer Pool-Übung ----------

export function openEvidence(ref) {
  const p = poolEntry(ref);
  if (!p) return;
  const muscleLinks = (keys) => (keys.length
    ? h('span', { class: 'wrap' }, keys.map((m) => h('button', { class: 'chip small', type: 'button', onclick: () => openMuscleInfo(m) }, MUSCLES[m], icon('info', { size: 14, cls: 'inline' }))))
    : h('span', { class: 'muted' }, '–'));
  // Cardio (v1.8): Muskeln nur zur Info, sie zählen nicht für die Muskelkarte.
  const m = p.involved || p.muscles;
  // v2.0: Animation mit Kernpunkten, wenn für die Übung vorhanden
  const anim = hasAnimation(ref) ? animationCard(ref) : null;
  // Quellen der Hinweise kommen ans Ende der Liste und bekommen Nummern [1], [2] …
  const known = new Set(p.sources.map((s) => s.url));
  const extra = warningSources(ref).filter((s) => !known.has(s.url));
  const allSources = [...p.sources, ...extra];
  const num = new Map(warningSources(ref).map((s) => [s.url, allSources.findIndex((x) => x.url === s.url) + 1]));
  openSheet(h('div', { class: 'info' },
    warnBox(ref, num),
    anim ? anim.el : null,
    anim ? h('h3', {}, 'Muskeln') : null,
    p.involved ? h('p', { class: 'muted small' }, 'Cardio zählt nicht für die Muskelkarte. Die Muskeln unten sind nur zur Information.') : null,
    h('p', {}, h('b', {}, p.involved ? 'Hauptsächlich beteiligt: ' : 'Primär: '), muscleLinks(m.primary)),
    h('p', {}, h('b', {}, p.involved ? 'Mitbeteiligt: ' : 'Sekundär: '), muscleLinks(m.secondary)),
    h('p', {}, h('b', {}, 'Braucht: '), gearOf(p).map((k) => GEAR[k]).join(', ') || 'kein Zubehör'),
    p.kind === 'cardio' ? null : h('p', {}, h('b', {}, 'Art: '), p.compound ? 'Mehrgelenkige Grundübung' : 'Eingelenkige Übung'),
    // v2.34.0: alles Weitere eingeklappt (Ebene 3)
    h('details', { class: 'more' }, h('summary', {}, 'Details und Quellen', icon('down', { size: 16, cls: 'inline' })),
      warnDetails(ref),
      p.others.length ? h('p', {}, h('b', {}, 'Außerdem beteiligt: '), p.others.join('; ')) : null,
      h('p', {}, h('b', {}, 'Belastbarkeit: '), h('span', { class: `conf ${p.confidence}` }, CONFIDENCE[p.confidence]), ` · ${p.basis}`),
      p.note ? h('p', {}, p.note) : null,
      p.kind === 'cardio' ? null : h('p', { class: 'muted small' }, 'Die Einordnung nach Gelenken ist eine Konvention der App, keine Studienaussage. Der Plan-Assistent kürzt bei „Zeit ändern“ zuerst eingelenkige Übungen und verlängert zuerst mehrgelenkige.'),
      h('h3', {}, 'Quellen'),
      sourceList(allSources, num.size ? num : null),
      h('p', { class: 'muted small' }, `Geprüft am ${fmtDate(POOL_CHECKED_AT)}. Muskelaktivität im EMG sagt nicht direkt etwas über Muskelwachstum aus; Technik und Variante verändern die Verteilung.`)),
    h('button', { class: 'link small glossary-link', type: 'button', onclick: openGlossary }, 'Begriffe erklärt')
  ), { title: p.name, full: !!anim, onClose: anim ? anim.stop : null });
}

// ---------- Startpool ----------

function checkBox(state) {
  return h('span', { class: `box${state ? ' on' : ''}`, 'aria-hidden': 'true' }, state === 'some' ? icon('minus', { size: 16 }) : state ? icon('check', { size: 16 }) : null);
}

// v2.8.0: Alle Pool-Übungen auf einmal – mit Bestätigung (Leerzustand der Übungen-Liste).
function confirmAddAll(rerender) {
  const inLib = poolRefsInLibrary(lib.listExercises({ includeArchived: true }));
  const owned = ownedGear(store.get('settings'));
  const open = POOL.filter((p) => !inLib.has(p.ref));
  const todo = open.filter((p) => fitsGear(p, owned));
  const cardio = todo.filter((p) => p.kind === 'cardio').length;
  const sheet = openSheet(h('div', { class: 'confirm-all' },
    h('p', { class: 'muted' }, 'Was du nicht brauchst, kannst du später archivieren.'),
    owned && open.length > todo.length ? h('p', { class: 'muted small' }, `${open.length - todo.length} Übungen passen nicht zu deinem Equipment und bleiben im Pool.`) : null,
    h('div', { class: 'card sum' },
      h('span', {}, 'Kraft und Körpergewicht', h('b', {}, String(todo.length - cardio))),
      h('span', {}, 'Cardio-Geräte', h('b', {}, String(cardio)))),
    h('div', { class: 'stack-btns' },
      h('button', { class: 'btn primary', type: 'button', onclick: () => {
        const r = lib.addManyFromPool(todo.map((p) => p.ref));
        sheet.close();
        toast(r.failed.length ? `${r.added + r.restored} Übungen hinzugefügt, ${r.failed.length} nicht (Name schon vergeben).` : `${r.added + r.restored} Übungen hinzugefügt.`, { error: r.failed.length > 0 });
        rerender();
      } }, `${todo.length} übernehmen`),
      h('button', { class: 'btn', type: 'button', onclick: () => sheet.close() }, 'Abbrechen'))),
  { title: owned ? `${todo.length} passende Übungen übernehmen?` : `Alle ${todo.length} Übungen übernehmen?` });
}

function openPool(rerender) {
  const local = { query: '', region: null, muscle: null, equip: null, mine: true, select: false, picked: new Set() };
  const listBox = h('div');
  const selBox = h('div');
  const barBox = h('div', { class: 'pool-bar-wrap' });
  const draw = () => {
    const inLib = poolRefsInLibrary(lib.listExercises());
    const items = POOL
      .filter((p) => lib.matchesQuery({ name: p.name, note: '' }, local.query) && lib.inRegion(p, local.region)
        && (!local.muscle || p.muscles.primary.includes(local.muscle)) && (!local.equip || p.equipment === local.equip)
        && fitsGear(p, local.mine ? ownedGear(store.get('settings')) : null))
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
    countLine.textContent = items.length === POOL.length ? `${POOL.length} Übungen` : `${items.length} von ${POOL.length} Übungen`;
    countLine.textContent += local.mine && ownedGear(store.get('settings')) ? ' · Mein Equipment' : '';
    // Auswählen-Modus (v2.8.0): Haken statt „+“, „Alle auswählen“ gilt für die angezeigten, noch nicht übernommenen Übungen.
    const selectable = items.filter((p) => !inLib.has(p.ref));
    for (const ref of [...local.picked]) if (inLib.has(ref)) local.picked.delete(ref);
    const shownPicked = selectable.filter((p) => local.picked.has(p.ref)).length;
    const allState = !selectable.length || !shownPicked ? false : shownPicked === selectable.length ? true : 'some';
    selBox.replaceChildren(local.select ? h('button', { class: 'selrow', type: 'button', disabled: !selectable.length,
      onclick: () => {
        if (allState === true) selectable.forEach((p) => local.picked.delete(p.ref)); else selectable.forEach((p) => local.picked.add(p.ref));
        draw();
      } },
      checkBox(allState), h('b', {}, !selectable.length ? 'Alles Angezeigte ist schon drin' : allState === true ? 'Auswahl aufheben' : `Alle ${selectable.length} auswählen`),
      h('small', {}, `${local.picked.size} gewählt`)) : '');
    barBox.replaceChildren(local.select ? h('div', { class: 'pool-bar' },
      h('button', { class: 'btn primary', type: 'button', disabled: !local.picked.size, onclick: () => {
        const r = lib.addManyFromPool([...local.picked]);
        local.picked.clear(); local.select = false;
        toast(r.failed.length ? `${r.added + r.restored} Übungen hinzugefügt, ${r.failed.length} nicht (Name schon vergeben).` : `${r.added + r.restored} Übungen hinzugefügt.`, { error: r.failed.length > 0 });
        drawMode(); draw(); rerender();
      } }, local.picked.size ? `${local.picked.size} übernehmen` : 'Übungen auswählen')) : '');
    listBox.replaceChildren(items.length
      ? h('div', { class: 'card list' }, items.map((p) => {
        const added = inLib.has(p.ref);
        const fig = h('span', { class: 'fig-ic' }, miniFigure(p, store.get('settings').figure));
        const text = [h('b', {}, p.name, h('span', { class: 'eq' }, EQUIPMENT[p.equipment])), h('small', {}, lib.muscleSummary(p))];
        if (local.select) {
          const on = local.picked.has(p.ref);
          return added
            ? h('div', { class: 'row dimrow', 'data-ref': p.ref }, h('span', { class: 'box dashed', 'aria-hidden': 'true' }), fig, h('span', { class: 't' }, ...text), h('span', { class: 'added' }, 'drin'))
            : h('button', { class: `row pickrow${on ? ' picked' : ''}`, type: 'button', 'data-ref': p.ref, 'aria-pressed': String(on),
              onclick: () => { if (on) local.picked.delete(p.ref); else local.picked.add(p.ref); draw(); } },
              checkBox(on), fig, h('span', { class: 't' }, ...text));
        }
        return h('div', { class: 'row', 'data-ref': p.ref },
          fig,
          h('button', { class: 't plain', type: 'button', onclick: () => openEvidence(p.ref), 'aria-label': `${p.name}: Muskeln und Quellen` }, ...text),
          added
            ? h('span', { class: 'added' }, icon('check', { size: 16 }), 'drin')
            : h('button', { class: 'add', type: 'button', 'aria-label': `${p.name} hinzufügen`, onclick: () => {
              const r = lib.addFromPool(p.ref);
              if (r.ok) { toast(`${p.name} ${r.restored ? 'wiederhergestellt' : 'hinzugefügt'}.`); draw(); rerender(); }
              else toast(r.errors[0], { error: true });
            } }, icon('plus', { size: 22 })));
      }))
      : h('p', { class: 'muted empty-line' }, 'Keine Übung gefunden.'));
  };
  // v1.5: bei vielen Übungen zusätzlich Muskel (innerhalb der Region) und Gerät filtern.
  const countLine = h('p', { class: 'muted small pool-count' });
  const hint = h('p', { class: 'muted small' });
  const modeBtn = h('button', { class: 'chip small', type: 'button' });
  const drawMode = () => {
    hint.textContent = local.select ? 'Tippe Übungen an, die du übernehmen möchtest.' : 'Tippe auf eine Übung für Muskeln und Quellen, auf „+“ zum Übernehmen.';
    modeBtn.textContent = local.select ? 'Fertig' : 'Auswählen';
    modeBtn.classList.toggle('on', local.select);
    modeBtn.setAttribute('aria-pressed', String(local.select));
  };
  modeBtn.addEventListener('click', () => { local.select = !local.select; local.picked.clear(); drawMode(); draw(); });
  // v2.31.0: „Nur mein Equipment“ (nur sichtbar, wenn Equipment festgelegt ist) und Zugang zur Auswahl.
  const mineRow = h('div', { class: 'pool-mine' });
  const drawMine = () => {
    const owned = ownedGear(store.get('settings'));
    mineRow.replaceChildren(
      owned ? h('button', { class: `chip small${local.mine ? ' on' : ''}`, type: 'button', 'aria-pressed': String(local.mine),
        onclick: () => { local.mine = !local.mine; drawMine(); draw(); } }, 'Nur mein Equipment') : '',
      h('button', { class: 'link', type: 'button', onclick: () => {
        openSheet(h('div', {}, h('p', { class: 'muted small' }, 'Körpergewicht ohne Zubehör ist immer dabei.'),
          gearPicker(() => { drawMine(); draw(); })), { title: 'Mein Equipment' });
      } }, owned ? 'Equipment ändern' : 'Mein Equipment festlegen'));
  };
  const body = h('div', {},
    h('div', { class: 'pool-top' }, hint, modeBtn),
    searchField('', 'Im Pool suchen', (v) => { local.query = v; draw(); }),
    mineRow,
    h('div', { class: 'chips-wrap' }),
    countLine,
    selBox,
    listBox,
    barBox);
  const chipsWrap = body.querySelector('.chips-wrap');
  const chip = (on, label, onclick) => h('button', { class: `chip small${on ? ' on' : ''}`, type: 'button', 'aria-pressed': String(on), onclick }, label);
  const drawChips = () => {
    const region = lib.FILTER_REGIONS.find((r) => r.key === local.region);
    chipsWrap.replaceChildren(...[
      regionChips(local.region, (r) => { local.region = r; local.muscle = null; drawChips(); draw(); }),
      region && region.muscles.length > 1 ? h('div', { class: 'chips', role: 'toolbar', 'aria-label': 'Nach Muskel filtern' },
        region.muscles.map((m) => chip(local.muscle === m, MUSCLES[m], () => { local.muscle = local.muscle === m ? null : m; drawChips(); draw(); }))) : null,
      h('div', { class: 'chips', role: 'toolbar', 'aria-label': 'Nach Gerät filtern' },
        Object.entries(EQUIPMENT).map(([k, label]) => chip(local.equip === k, label, () => { local.equip = local.equip === k ? null : k; drawChips(); draw(); })))
    ].filter(Boolean));
  };
  drawMode();
  drawChips();
  drawMine();
  draw();
  openSheet(body, { title: 'Startpool', full: true });
}

// ---------- Editor ----------

function musclePicker(title, selected, blocked, onDone) {
  const sel = new Set(selected);
  const body = h('div');
  const draw = () => body.replaceChildren(
    h('p', { class: 'muted small' }, 'Antippen zum Auswählen. ', icon('info', { size: 14, cls: 'inline' }), ' zeigt Infos zur Gruppe.'),
    ...lib.REGIONS.map((r) => h('div', {},
      h('div', { class: 'sec' }, r.label),
      h('div', { class: 'wrap' }, r.muscles.map((m) => {
        const isBlocked = blocked.includes(m);
        return h('span', { class: 'chip-pair' },
          h('button', { class: `chip${sel.has(m) ? ' on' : ''}`, type: 'button', disabled: isBlocked, 'aria-pressed': String(sel.has(m)), title: isBlocked ? 'Schon in der anderen Liste' : '', onclick: () => { sel.has(m) ? sel.delete(m) : sel.add(m); draw(); } }, MUSCLES[m]),
          infoButton(`Info ${MUSCLES[m]}`, () => openMuscleInfo(m)));
      })))),
    h('button', { class: 'btn primary block sticky-bottom', type: 'button', onclick: () => { sheet.close(); onDone([...sel]); } }, 'Übernehmen'));
  draw();
  const sheet = openSheet(body, { title, full: true });
}

export function openEditor(existing, rerender) {
  const isNew = !existing;
  const ex = existing ? structuredClone(existing) : createExercise();
  const pool = ex.source?.origin === 'builtin' ? poolEntry(ex.source.ref) : null;

  const nameInput = h('input', { class: 'input', type: 'text', value: ex.name, placeholder: 'z. B. High Row', 'aria-label': 'Name', maxlength: '80', autocapitalize: 'sentences' });
  const noteInput = h('textarea', { class: 'area', rows: '3', maxlength: String(MAX_NOTE_CHARS), placeholder: 'Variante, Geräteeinstellung, Ausführung – z. B. Plate Loaded (Hammer), Sitz 4, Griff eng', 'aria-label': 'Notiz' });
  noteInput.value = ex.note;
  nameInput.addEventListener('input', () => { ex.name = nameInput.value; });
  noteInput.addEventListener('input', () => { ex.note = noteInput.value; });

  const kindBox = h('div');
  let drawExtra = null; // v2.26.0: weiter unten gesetzt, hängt vom Typ ab
  const drawKind = () => kindBox.replaceChildren(h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Typ' },
    EXERCISE_KINDS.map((k) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(ex.kind === k), class: ex.kind === k ? 'on' : '', onclick: () => { ex.kind = k; drawKind(); drawExtra?.(); drawCompound?.(); drawTimed?.(); } }, KIND_LABEL[k]))));

  const musclesBox = h('div');
  const drawMuscles = () => {
    const chipRow = (keys, which) => h('div', { class: 'wrap' },
      keys.map((m) => h('span', { class: 'chip-pair' }, h('span', { class: 'chip on static' }, MUSCLES[m]), infoButton(`Info ${MUSCLES[m]}`, () => openMuscleInfo(m)))),
      h('button', { class: 'chip', type: 'button', onclick: () => musclePicker(which === 'primary' ? 'Primäre Muskeln' : 'Sekundäre Muskeln', ex.muscles[which], ex.muscles[which === 'primary' ? 'secondary' : 'primary'], (list) => { ex.muscles[which] = list; drawMuscles(); drawSource(); drawCompound(); }) }, keys.length ? 'Ändern' : '+ Muskel'));
    musclesBox.replaceChildren(
      h('div', { class: 'field' }, h('div', { class: 'label-row' }, h('label', {}, 'Primär'), infoButton('Alle Muskelgruppen', openMuscleOverview)), chipRow(ex.muscles.primary, 'primary')),
      h('div', { class: 'field' }, h('label', {}, 'Sekundär'), chipRow(ex.muscles.secondary, 'secondary')));
  };

  // v3.12.0 (#309): Schalter „Grundübung“ nur für eigene Kraftübungen (Pool-Übungen sind ausdrücklich eingeordnet).
  // Ohne Eingabe gilt die Heuristik aus plan-analysis.js (ab 3 beteiligten Muskeln; Konvention der App).
  const compoundBox = h('div', { class: 'field' });
  const drawCompound = () => {
    compoundBox.hidden = ex.kind === 'cardio' || !!pool;
    if (compoundBox.hidden) { if (ex.kind === 'cardio') delete ex.compound; compoundBox.replaceChildren(); return; }
    const on = isCompound(ex), auto = typeof ex.compound !== 'boolean';
    compoundBox.replaceChildren(
      h('label', {}, 'Grundübung (mehrgelenkig)'),
      h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Grundübung' },
        [[true, 'Ja'], [false, 'Nein']].map(([v, label]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(on === v), class: on === v ? 'on' : '',
          onclick: () => { ex.compound = v; drawCompound(); } }, label))),
      h('p', { class: 'muted small' }, auto
        ? 'Automatisch vorgeschlagen: ab 3 beteiligten Muskeln gilt eine Übung als mehrgelenkig (Konvention der App, keine Studienaussage).'
        : 'Von dir festgelegt. Der Plan-Assistent kürzt bei „Zeit ändern“ zuerst eingelenkige Übungen und verlängert zuerst Grundübungen.'),
      auto ? null : h('button', { class: 'link', type: 'button', onclick: () => { delete ex.compound; drawCompound(); } }, 'Automatisch'));
  };

  // v3.13.0 (M2): eigene Übungen können in Sekunden gemessen werden (Halteübungen wie Plank); Pool-Übungen nach ref.
  const timedBox = h('div', { class: 'field' });
  const drawTimed = () => {
    timedBox.hidden = ex.kind === 'cardio' || !!pool;
    if (timedBox.hidden) { if (ex.kind === 'cardio') delete ex.timed; timedBox.replaceChildren(); return; }
    const on = isTimed(ex);
    timedBox.replaceChildren(h('label', {}, 'Messen in'),
      h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Messen in' },
        [[false, 'Wiederholungen'], [true, 'Sekunden']].map(([v, label]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(on === v), class: on === v ? 'on' : '',
          onclick: () => { if (v) ex.timed = true; else delete ex.timed; drawTimed(); } }, label))),
      on ? h('p', { class: 'muted small' }, 'Für Halteübungen: Im Training trägst du die Haltezeit ein (z. B. 45 oder 1:30).') : null);
  };

  const setsValue = h('div', { class: 'step-val', 'aria-live': 'polite' }, String(ex.defaultWorkSets));
  const step = (d) => { ex.defaultWorkSets = Math.min(10, Math.max(1, ex.defaultWorkSets + d)); setsValue.textContent = String(ex.defaultWorkSets); };

  const sourceBox = h('div', { class: 'src' });
  const drawSource = () => {
    if (!pool) { sourceBox.replaceChildren('Quelle: eigene Übung'); return; }
    const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
    const changed = !(same(ex.muscles.primary, pool.muscles.primary) && same(ex.muscles.secondary, pool.muscles.secondary));
    sourceBox.replaceChildren('Quelle: Startpool · ',
      changed ? h('span', { class: 'warn' }, 'Muskeln geändert – eigene Angabe') : h('span', {}, `${VERIF_LABEL.verified} am ${fmtDate(POOL_CHECKED_AT)}, Belastbarkeit ${CONFIDENCE[pool.confidence]}`),
      ' ', h('button', { class: 'link', type: 'button', onclick: () => openEvidence(pool.ref) }, icon('info', { size: 14, cls: 'inline' }), ' Quellen'));
  };

  const save = () => {
    const r = lib.saveExercise(ex);
    if (!r.ok) { toast(r.errors[0], { error: true }); return; }
    sheet.close();
    toast(isNew ? 'Übung angelegt.' : 'Gespeichert.');
    rerender();
  };
  const archive = () => {
    const r = lib.setArchived(ex.id, !ex.archived);
    if (!r.ok) { toast(r.errors[0], { error: true }); return; }
    sheet.close();
    toast(ex.archived ? 'Übung wiederhergestellt.' : 'Übung archiviert. Alte Trainings bleiben erhalten.');
    rerender();
  };

  // Pausenzeit: eigener Wert oder Standard aus den Einstellungen (Timer ohne Ton, ab v0.5 im Training).
  const restBox = h('div');
  const drawRest = () => {
    const settings = store.get('settings');
    const own = Number.isInteger(ex.restSeconds);
    restBox.replaceChildren(h('div', { class: 'rest-row' },
      stepper({ value: effectiveRest(ex, settings), format: formatDuration, label: 'Pause', onStep: (v, d) => { ex.restSeconds = stepRest(v, d); if (!own) drawRest(); return ex.restSeconds; } }),
      own
        ? h('button', { class: 'link', type: 'button', onclick: () => { ex.restSeconds = null; drawRest(); } }, `Standard (${formatDuration(settings.restSeconds)})`)
        : h('span', { class: 'muted small' }, 'Standard aus den Einstellungen')));
  };
  drawRest();

  // v2.26.0 (A8, A4): Wiederholungen je Seite und Stangengewicht für die Scheiben-Anzeige.
  const extraBox = h('div');
  drawExtra = () => {
    if (ex.kind === 'cardio') { extraBox.replaceChildren(); return; }
    const settings = store.get('settings');
    const side = isPerSide(ex);
    const sideField = h('div', { class: 'field' }, h('label', {}, 'Wiederholungen'),
      h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Wiederholungen' },
        [[false, 'Normal'], [true, 'Je Seite']].map(([v, l]) => h('button', { type: 'button', role: 'radio', class: side === v ? 'on' : '', 'aria-checked': String(side === v), onclick: () => { ex.perSide = v; drawExtra(); } }, l))),
      h('p', { class: 'muted small' }, side ? 'Du trägst die Wiederholungen einer Seite ein (z. B. 8 pro Bein). Im Training steht „je Seite“ dabei.' : 'Beide Seiten gleichzeitig oder abwechselnd – die Zahl gilt für den ganzen Satz.'));
    if (ex.kind !== 'strength') { extraBox.replaceChildren(sideField); return; }
    const own = typeof ex.barKg === 'number';
    const pre = isBarbell(ex);
    const barRow = own
      ? h('div', { class: 'rest-row' },
        stepper({ value: ex.barKg, format: (v) => `${fmtNum(v)} kg`, label: 'Stange', onStep: (v, d) => { ex.barKg = Math.max(BAR_KG_MIN, Math.min(BAR_KG_MAX, v + d * 2.5)); return ex.barKg; } }),
        h('button', { class: 'link', type: 'button', onclick: () => { ex.barKg = null; drawExtra(); } }, pre ? `Standard (${fmtNum(settings.barKg ?? 20)} kg)` : 'Aus'))
      : h('div', { class: 'rest-row' },
        h('span', { class: 'muted small' }, pre ? `Standard-Stange (${fmtNum(settings.barKg ?? 20)} kg)` : 'Keine Scheiben-Anzeige'),
        h('button', { class: 'link', type: 'button', onclick: () => { ex.barKg = settings.barKg ?? 20; drawExtra(); } }, pre ? 'Eigene Stange' : 'Einschalten'));
    extraBox.replaceChildren(sideField,
      h('div', { class: 'field' }, h('label', {}, 'Stange für „Scheiben pro Seite“'), barRow,
        settings.plateMath === false ? h('p', { class: 'muted small' }, 'Die Anzeige ist in den Einstellungen ausgeschaltet.') : null));
  };
  drawExtra();

  drawKind(); drawMuscles(); drawSource(); drawCompound(); drawTimed();
  const body = h('form', { class: 'editor', onsubmit: (e) => { e.preventDefault(); save(); } },
    h('div', { class: 'field' }, h('label', {}, 'Name'), nameInput),
    h('div', { class: 'field' }, h('label', {}, 'Typ'), kindBox),
    musclesBox,
    compoundBox,
    timedBox,
    groupField(ex),
    h('div', { class: 'field' }, h('label', {}, 'Arbeitssätze (Standard)'),
      h('div', { class: 'step' },
        h('button', { type: 'button', 'aria-label': 'Weniger Sätze', onclick: () => step(-1) }, icon('minus')), setsValue,
        h('button', { type: 'button', 'aria-label': 'Mehr Sätze', onclick: () => step(1) }, icon('plus')))),
    h('div', { class: 'field' }, h('label', {}, 'Pause zwischen Sätzen'), restBox),
    extraBox,
    h('div', { class: 'field' }, h('label', {}, 'Notiz'), noteInput, sourceBox),
    !isNew ? h('button', { class: 'btn block subtle', type: 'button', onclick: archive }, ex.archived ? 'Wiederherstellen' : 'Archivieren') : null,
    h('button', { class: 'btn primary block sticky-bottom', type: 'submit' }, ex.archived ? 'Speichern (archiviert)' : 'Speichern'));
  // Reiter: Details, Verlauf (wenn es Trainings gibt), Technik (wenn die Übung eine Animation hat, v2.0.1).
  let content = body;
  let anim = null;
  const tabs = [['details', 'Details']];
  if (!isNew && hasHistory(ex.id)) tabs.push(['history', 'Verlauf']);
  const techRef = !isNew && ex.source && ex.source.ref && hasAnimation(ex.source.ref) ? ex.source.ref : null;
  if (techRef) tabs.push(['tech', 'Technik']);
  if (tabs.length > 1) {
    const panel = h('div', { hidden: true });
    const segBox = h('div', { class: 'seg ex-seg', role: 'tablist', 'aria-label': 'Ansicht' });
    const show = (which) => {
      if (anim) { anim.stop(); anim = null; }
      body.hidden = which !== 'details';
      panel.hidden = which === 'details';
      panel.replaceChildren();
      if (which === 'history') panel.replaceChildren(progressPanel(lib.getExercise(ex.id) || ex));
      if (which === 'tech') { anim = animationCard(techRef); panel.replaceChildren(anim.el); }
      segBox.replaceChildren(...tabs.map(([k, label]) =>
        h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === which), class: k === which ? 'on' : '', onclick: () => show(k) }, label)));
    };
    show('details');
    content = h('div', {}, segBox, body, panel);
  }
  const sheet = openSheet(content, { title: isNew ? 'Neue Übung' : ex.name || 'Übung', full: true, onClose: () => { if (anim) anim.stop(); } });
  if (isNew) setTimeout(() => nameInput.focus(), 250);
}

// ---------- Liste ----------

function openAddChoice(rerender) {
  const sheet = openSheet(h('div', {},
    h('button', { class: 'opt', type: 'button', onclick: () => { sheet.close(); openPool(rerender); } },
      h('span', { class: 'ic' }, icon('list', { size: 22 })), h('span', {}, h('b', {}, 'Aus Startpool'), h('small', {}, `${POOL.length} recherchierte Grundübungen`))),
    h('button', { class: 'opt', type: 'button', onclick: () => { sheet.close(); openEditor(null, rerender); } },
      h('span', { class: 'ic' }, icon('edit', { size: 22 })), h('span', {}, h('b', {}, 'Eigene Übung'), h('small', {}, 'Name, Muskelgruppen, Sätze, Notiz')))
  ), { title: 'Übung hinzufügen' });
}

// DEV-Markierung (v2.0.1, vorübergehend): Übungen mit Animation dezent kennzeichnen. Zum Entfernen auf false setzen und später Block + CSS .dev-anim löschen.
const DEV_MARK_ANIM = true;

function exerciseRow(ex, rerender) {
  return h('button', { class: 'row', type: 'button', onclick: () => openEditor(ex, rerender) },
    h('span', { class: 'fig-ic' }, miniFigure(ex, store.get('settings').figure)), // v1.4 Piktogramm (Entscheidung 7 B)
    h('span', { class: 't' },
      h('b', {}, ex.name, DEV_MARK_ANIM && ex.source && ex.source.ref && hasAnimation(ex.source.ref)
        ? h('span', { class: 'dev-anim', title: 'Hat Technik-Animation', 'aria-label': 'Hat Technik-Animation' }, icon('motion', { size: 13, cls: 'inline' })) : null),
      h('small', {}, ex.kind === 'cardio' && !ex.muscles.primary.length ? 'Cardio' : lib.muscleSummary(ex)),
      ex.note ? h('i', {}, icon('edit', { size: 13, cls: 'inline' }), ` ${ex.note}`) : null),
    h('span', { class: 'chev' }, icon('chevron', { size: 18 })));
}

export function exercisesView(rerender) {
  const all = lib.listExercises({ includeArchived: true });
  const active = all.filter((e) => !e.archived);
  const archived = all.filter((e) => e.archived);
  const listBox = h('div');

  const drawList = () => {
    const sections = lib.groupedExercises(active, { query: state.query, region: state.region });
    if (!active.length) {
      listBox.replaceChildren(h('div', { class: 'card empty' },
        h('div', { class: 'big' }, icon('train', { size: 44 })), h('h2', {}, 'Noch keine Übungen'),
        h('p', { class: 'muted' }, 'Übernimm Grundübungen aus dem Startpool oder lege eigene an.'),
        h('div', { class: 'row-btns' },
          h('button', { class: 'btn primary', type: 'button', onclick: () => confirmAddAll(rerender) }, ownedGear(store.get('settings')) ? 'Passende Startpool-Übungen übernehmen' : `Alle ${POOL.length} Startpool-Übungen übernehmen`),
          h('button', { class: 'btn', type: 'button', onclick: () => openPool(rerender) }, 'Startpool durchsehen'),
          h('button', { class: 'btn', type: 'button', onclick: () => openEditor(null, rerender) }, 'Eigene Übung'))));
      return;
    }
    listBox.replaceChildren(
      ...(sections.length ? sections.map((s) => h('section', {}, h('div', { class: 'sec' }, s.label), h('div', { class: 'card list' }, s.items.map((e) => exerciseRow(e, rerender)))))
        : [h('p', { class: 'muted empty-line' }, 'Keine Übung passt zur Suche.')]),
      archived.length ? h('div', {},
        h('button', { class: 'link archived-toggle', type: 'button', onclick: () => { state.showArchived = !state.showArchived; drawList(); } },
          icon('chevron', { size: 16, cls: state.showArchived ? 'rot90' : '' }), ` Archiviert (${archived.length})`),
        state.showArchived ? h('div', { class: 'card list dim-list' }, archived.sort((a, b) => a.name.localeCompare(b.name, 'de')).map((e) => exerciseRow(e, rerender))) : null) : '');
  };

  const chipsBox = h('div', { class: 'chips-line' });
  const drawChips = () => chipsBox.replaceChildren(
    regionChips(state.region, (r) => { state.region = r; drawChips(); drawList(); }),
    infoButton('Infos zu den Muskelgruppen', openMuscleOverview));

  drawChips();
  drawList();
  return h('section', { class: 'exercises' },
    h('h1', {}, 'Übungen'),
    active.length ? searchField(state.query, 'Übung suchen', (v) => { state.query = v; drawList(); }) : null,
    active.length ? chipsBox : null,
    listBox,
    h('button', { class: 'fab', type: 'button', 'aria-label': 'Übung hinzufügen', onclick: () => openAddChoice(rerender) }, icon('plus', { size: 30 })));
}
