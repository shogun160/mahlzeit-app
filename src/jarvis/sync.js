import { state, saveState } from '../state.js';
import {
  addCustomItem,
  removeCustomItem,
  findCustomItemById,
  customKeyFor,
  DEFAULT_CUSTOM_CAT,
} from '../shopping-list/custom-items.js';
import { findIngredientKeyByLabel } from '../shopping-list/ingredient-search.js';
import { buildConsolidatedList } from '../shopping-list/consolidate.js';
import { allIngredients } from '../data/dishes.js';
import { parseEntry } from './parse.js';
import { loadJarvis, saveJarvis, isJarvisConfigured } from './store.js';
import * as haClient from './ha-client.js';

// Jarvis: Abgleich zwischen der Home-Assistant-Einkaufsliste und den eigenen
// Zutaten der App.
//
// Die HA-Liste bleibt der Stand "was noch fehlt". Zwei Richtungen:
//   - pullJarvis()      HA → App: neue offene Eintraege importieren; per Sprache
//                       geloeschte/abgehakte Eintraege in der App nachziehen.
//   - reconcileJarvis() App → HA: in der App abgehakte/geloeschte Eintraege in
//                       HA entfernen, ent-hakte wieder anlegen.
//
// Gegen Echos: pullJarvis loest die Zuordnung eines Eintrags, den es aus HA
// uebernimmt, BEVOR es die App aendert. Der darauf folgende Abgleich sieht
// diese Zuordnung nicht mehr und schickt nichts zurueck.
//
// Alles laeuft hintereinander (exclusive), damit ein Abruf und ein Abgleich
// nie gleichzeitig an denselben Zuordnungen schreiben.

// Entprellung des Abgleichs: schnelles Ab- und wieder Anhaken soll keine
// Requests erzeugen. Massgeblich ist nur der Stand nach der Pause.
const RECONCILE_DELAY_MS = 1500;

let client = haClient;
let onAppChange = () => {};
let reconcileTimer = null;
let chain = Promise.resolve();

// onChange: Liste neu rendern + speichern (in main.js: refresh).
// client: nur fuer die Node-Simulation (sync.test.mjs) austauschbar.
export function initJarvis({ onChange, client: override } = {}) {
  if (onChange) onAppChange = onChange;
  if (override) client = override;
}

function exclusive(fn) {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

function config() {
  const j = loadJarvis();
  return { url: j.url, entity: j.entity, token: j.token };
}

function norm(value) {
  return String(value ?? '').trim().toLowerCase();
}

// Gilt als erledigt: abgehakt (eigener Key ODER Registry-Bezug — bei
// Verschmelzung mit einer Rezept-Zeile haengt der Haken dort) oder nicht mehr
// vorhanden (geloescht, beim Wochenwechsel abgeraeumt, beim Umbenennen per
// Clash geschluckt).
function isItemDone(item) {
  if (!item) return true;
  if (state.checkedShopping.has(customKeyFor(item.id))) return true;
  const ref = findIngredientKeyByLabel(item.label);
  return !!(ref && state.checkedShopping.has(ref));
}

// Der Key, an dem der Haken dieses Items in der Liste haengt: der Registry-Key,
// wenn es diese Woche an einer Rezept-Zeile haengt, sonst der eigene.
function checkKeyFor(item) {
  const ref = findIngredientKeyByLabel(item.label);
  if (ref && buildConsolidatedList()[ref]?.customExtra?.id === item.id) return ref;
  return customKeyFor(item.id);
}

// Ordnet 'readding'-Zuordnungen ihre neue uid zu. Kandidat ist nur ein OFFENER
// HA-Eintrag mit gleichem Text, dessen uid noch nirgends zugeordnet ist. Bei
// null oder mehreren Kandidaten bleibt die Zuordnung offen — beim naechsten
// Abruf neuer Versuch, statt zu raten.
export function resolvePendingUids(links, haItems) {
  const linked = new Set(links.map((l) => l.uid).filter(Boolean));
  for (const link of links) {
    if (link.status !== 'readding') continue;
    const candidates = haItems.filter((it) =>
      it.status === 'needs_action' && norm(it.summary) === norm(link.summary) && !linked.has(it.uid));
    if (candidates.length !== 1) continue;
    link.uid = candidates[0].uid;
    link.status = 'open';
    linked.add(link.uid);
  }
}

// 'removed'-Zuordnungen, deren Item weg ist, koennen nie wieder angelegt
// werden — weg damit.
function dropDeadLinks(j) {
  const before = j.links.length;
  j.links = j.links.filter((l) => !(l.status === 'removed' && !findCustomItemById(l.itemId)));
  return j.links.length !== before;
}

// ---------- HA → App ----------

// Wird ein Eintrag importiert, der auf eine schon abgehakte Zutat trifft
// ("Milch" gekauft, jetzt wieder "Milch" gesagt), ist sie wieder offen. Ohne
// das wuerde der naechste Abgleich den frischen HA-Eintrag sofort entfernen.
// Alte 'removed'-Zuordnungen des Items fallen weg: der neue Eintrag vertritt es
// jetzt in HA, ein Ent-Haken darf die alten Texte nicht zusaetzlich anlegen.
function reopenForImport(item, j) {
  if (isItemDone(item)) {
    state.checkedShopping.delete(customKeyFor(item.id));
    const ref = findIngredientKeyByLabel(item.label);
    if (ref) state.checkedShopping.delete(ref);
  }
  j.links = j.links.filter((l) => !(l.itemId === item.id && l.status === 'removed'));
}

function importEntry(haItem, j) {
  const { name, qty } = parseEntry(haItem.summary, haItem.description);
  const key = findIngredientKeyByLabel(name);
  const ing = key ? allIngredients[key] : null;
  const label = ing ? ing.label : name;
  // Ohne erkannte Menge die Menge eines bestehenden gleichnamigen Eintrags
  // nicht mit "" ueberschreiben — addCustomItem uebernimmt alle Felder.
  const existing = state.customItems.find((it) => norm(it.label) === norm(label));
  const result = addCustomItem({
    label,
    cat: ing ? ing.cat : (existing?.cat ?? DEFAULT_CUSTOM_CAT),
    qty: qty || existing?.qty || '',
  });
  if (!result) return false;
  reopenForImport(result.item, j);
  j.links.push({ uid: haItem.uid, itemId: result.item.id, summary: haItem.summary, status: 'open' });
  return true;
}

async function pullInner() {
  const cfg = config();
  const items = await client.getItems(cfg);
  const j = loadJarvis();
  let appChanged = false;

  resolvePendingUids(j.links, items);
  const byUid = new Map(items.map((it) => [it.uid, it]));

  // Zuordnungen, deren HA-Eintrag per Sprache geloescht oder abgehakt wurde.
  // Erst aus den Zuordnungen nehmen, dann die App aendern — so loest die
  // Aenderung keinen Rueck-Abgleich aus.
  const fromHa = [];
  j.links = j.links.filter((link) => {
    if (link.status !== 'open') return true;
    const haItem = byUid.get(link.uid);
    if (haItem && haItem.status === 'needs_action') return true;
    fromHa.push({ link, kind: haItem ? 'completed' : 'deleted' });
    return false;
  });

  for (const { link, kind } of fromHa) {
    // Zeigt noch ein anderer offener HA-Eintrag auf dasselbe Item, steht es
    // dort weiter aus — dann bleibt es in der App, wie es ist.
    if (j.links.some((l) => l.itemId === link.itemId && l.status !== 'removed')) continue;
    const item = findCustomItemById(link.itemId);
    if (!item) continue;
    if (kind === 'deleted') {
      // Bei Verschmelzung mit einer Rezept-Zeile geht nur der eigene Zusatz,
      // die Rezept-Menge bleibt (removeCustomItem fasst den Registry-Key nicht an).
      removeCustomItem(item.id);
    } else {
      state.checkedShopping.add(checkKeyFor(item));
    }
    appChanged = true;
  }

  // Neue offene Eintraege importieren. Zugeordnete uids nie doppelt — auch
  // nicht, wenn das Item in der App inzwischen umbenannt wurde.
  // Ein offener Eintrag mit dem Text einer noch nicht aufgeloesten
  // 'readding'-Zuordnung ist wahrscheinlich genau dieser — nicht importieren.
  const linkedUids = new Set(j.links.map((l) => l.uid).filter(Boolean));
  const pending = new Set(j.links.filter((l) => l.status === 'readding').map((l) => norm(l.summary)));
  let imported = 0;
  for (const haItem of items) {
    if (haItem.status !== 'needs_action') continue;
    if (linkedUids.has(haItem.uid) || pending.has(norm(haItem.summary))) continue;
    if (!importEntry(haItem, j)) continue;
    linkedUids.add(haItem.uid);
    imported += 1;
    appChanged = true;
  }

  dropDeadLinks(j);
  saveJarvis();
  if (appChanged) {
    saveState();
    onAppChange();
  }

  // Ausstehende Rueckmeldungen (z. B. im Flugmodus abgehakt) gleich nachholen.
  await reconcileInner();
  return imported;
}

// Abruf. Ohne Konfiguration: sofort zurueck, kein Request.
// manual: Fehler werfen (fuer den Toast), sonst still schlucken.
// Rueckgabe: Anzahl uebernommener Eintraege.
export function pullJarvis({ manual = false } = {}) {
  if (!isJarvisConfigured()) return Promise.resolve(0);
  const run = exclusive(pullInner);
  return manual ? run : run.catch(() => 0);
}

// ---------- App → HA ----------

async function reconcileInner() {
  if (!isJarvisConfigured()) return;
  const j = loadJarvis();
  let changed = dropDeadLinks(j);

  const needsRemove = (l) => l.status !== 'removed' && isItemDone(findCustomItemById(l.itemId));
  const needsAdd = (l) => l.status === 'removed' && !isItemDone(findCustomItemById(l.itemId));
  if (!j.links.some((l) => needsRemove(l) || needsAdd(l))) {
    if (changed) saveJarvis();
    return;
  }

  const cfg = config();
  let items;
  try {
    items = await client.getItems(cfg);
  } catch {
    // Offline o. ae.: alles bleibt ausstehend, der naechste Abruf/Abgleich holt es nach.
    if (changed) saveJarvis();
    return;
  }

  resolvePendingUids(j.links, items);
  const byUid = new Map(items.map((it) => [it.uid, it]));
  let added = false;

  for (const link of j.links) {
    const item = findCustomItemById(link.itemId);
    const done = isItemDone(item);

    if (link.status === 'open' && done) {
      const haItem = byUid.get(link.uid);
      // Nur offene HA-Eintraege entfernen. Fehlt die uid in HA schon, gilt das
      // als erfolgreich; ein in HA erledigter Eintrag bleibt dort stehen.
      if (haItem && haItem.status === 'needs_action') {
        try { await client.removeItem(cfg, link.uid); } catch { continue; }
      }
      link.status = 'removed';
      changed = true;
    } else if (link.status === 'removed' && item && !done) {
      try { await client.addItem(cfg, link.summary); } catch { continue; }
      link.status = 'readding';
      link.uid = null;
      added = true;
      changed = true;
    }
  }

  // Neue uids der wieder angelegten Eintraege ermitteln.
  if (added) {
    try { resolvePendingUids(j.links, await client.getItems(cfg)); } catch { /* naechster Abruf */ }
  }

  dropDeadLinks(j);
  if (changed) saveJarvis();
}

export function reconcileJarvis() {
  if (!isJarvisConfigured()) return Promise.resolve();
  return exclusive(reconcileInner).catch(() => {});
}

// Nach jeder Aenderung aufrufen (zentral aus refresh()). Lokal billig: ohne
// ausstehende Aktion geht kein Request raus.
export function scheduleReconcile() {
  if (!isJarvisConfigured()) return;
  clearTimeout(reconcileTimer);
  reconcileTimer = setTimeout(() => {
    reconcileTimer = null;
    reconcileJarvis();
  }, RECONCILE_DELAY_MS);
}

// Beim Wechsel in den Hintergrund einen anstehenden Abgleich sofort ausfuehren
// — sonst wartet er, bis Android die WebView wieder weckt.
export function flushReconcile() {
  if (!reconcileTimer) return;
  clearTimeout(reconcileTimer);
  reconcileTimer = null;
  reconcileJarvis();
}
