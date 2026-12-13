// Node-Simulation fuer den Jarvis-Abgleich gegen ein HA-Mock.
// Aufruf: `node src/jarvis/sync.test.mjs`. Exit != 0 bei Fehler.

const store = {};
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};

const { state } = await import('../state.js');
const { customKeyFor, removeCustomItem } = await import('../shopping-list/custom-items.js');
const { JARVIS_STORAGE_KEY, loadJarvis, setJarvisConfig, clearJarvis, normalizeHaUrl, isInsecureHaUrl } = await import('./store.js');
const { initJarvis, pullJarvis, reconcileJarvis } = await import('./sync.js');

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log('  OK  ', name);
  else { failures++; console.error('  FAIL', name, detail ? `-> ${detail}` : ''); }
}

// ---- URL-Normalisierung ----
const urlCases = [
  ['abcd1234.ui.nabu.casa', 'https://abcd1234.ui.nabu.casa'],
  ['https://abcd1234.ui.nabu.casa/lovelace/0', 'https://abcd1234.ui.nabu.casa'],
  ['https://abcd1234.ui.nabu.casa:443/', 'https://abcd1234.ui.nabu.casa'],
  ['  https://abcd1234.ui.nabu.casa?x=1 ', 'https://abcd1234.ui.nabu.casa'],
  ['ha.example.de/', 'https://ha.example.de'],
  ['http://192.168.1.10:8123/', 'http://192.168.1.10:8123'],
  ['', ''],
];
for (const [input, expected] of urlCases) {
  const got = normalizeHaUrl(input);
  check(`URL "${input}" → "${expected}"`, got === expected, got);
}
check('http:// als unsicher erkannt', isInsecureHaUrl('http://192.168.1.10:8123') && !isInsecureHaUrl('https://x.ui.nabu.casa'));

// ---- HA-Mock ----
const ha = {
  items: [],
  calls: [],
  offline: false,
  nextUid: 1,
  add(summary, status = 'needs_action') {
    const it = { uid: `u${this.nextUid++}`, summary, status };
    this.items.push(it);
    return it;
  },
  find(summary, status = 'needs_action') {
    return this.items.filter((it) => it.summary === summary && it.status === status);
  },
};
const client = {
  async getItems() {
    ha.calls.push('get');
    if (ha.offline) throw new Error('offline');
    return ha.items.map((it) => ({ ...it }));
  },
  async removeItem(_cfg, uid) {
    ha.calls.push(`remove:${uid}`);
    if (ha.offline) throw new Error('offline');
    ha.items = ha.items.filter((it) => it.uid !== uid);
  },
  async addItem(_cfg, summary) {
    ha.calls.push(`add:${summary}`);
    if (ha.offline) throw new Error('offline');
    ha.add(summary);
  },
};
const writes = () => ha.calls.filter((c) => c !== 'get');

let refreshes = 0;
initJarvis({ client, onChange: () => { refreshes += 1; } });

const byLabel = (label) => state.customItems.find((it) => it.label === label);
const isOpenIn = (uid) => ha.items.some((it) => it.uid === uid && it.status === 'needs_action');

// ---- Ohne Konfiguration: kein Request ----
ha.add('Küchenrolle');
await pullJarvis();
await reconcileJarvis();
check('ohne Konfig: kein Request', ha.calls.length === 0, ha.calls.join(','));
check('ohne Konfig: nichts importiert', state.customItems.length === 0);

setJarvisConfig({ url: 'http://ha.local:8123/', entity: 'todo.shopping_list', token: 'geheim' });
check('URL ohne Slash am Ende', loadJarvis().url === 'http://ha.local:8123');

// Gericht mit Zwiebel planen (id 2), damit "Zwiebeln" an dessen Zeile haengt.
state.assignment = { Montag: 2 };
state.selected = { Montag: true };

// ---- Import ----
const zw = ha.add('2 Zwiebeln');
const kr = ha.items.find((it) => it.summary === 'Küchenrolle');
ha.add('Alt erledigt', 'completed');
const n = await pullJarvis({ manual: true });
check('Import: 2 Eintraege uebernommen', n === 2, `n=${n}`);
const zwItem = byLabel('Zwiebel');
check('Zwiebeln → bekannte Zutat "Zwiebel" (frisch)', zwItem && zwItem.cat === 'frisch' && zwItem.qty === '2');
const krItem = byLabel('Küchenrolle');
check('Küchenrolle → eigene Zutat (sonstig)', krItem && krItem.cat === 'sonstig' && krItem.qty === '');
check('Erledigte werden nicht importiert', !byLabel('Alt erledigt'));
check('Eintraege bleiben in HA', isOpenIn(zw.uid) && isOpenIn(kr.uid));
check('Import ohne Schreib-Request', writes().length === 0, writes().join(','));

// ---- Zweiter Abruf: keine Dopplung, auch nach Umbenennen ----
krItem.label = 'Küchenpapier';
await pullJarvis();
check('Zweiter Abruf: keine Dopplung', state.customItems.length === 2, state.customItems.map((i) => i.label).join(','));
krItem.label = 'Küchenrolle';

// ---- Persistenz der Zuordnung ----
const persisted = JSON.parse(store[JARVIS_STORAGE_KEY]);
check('Zuordnungen persistiert', persisted.links.length === 2);
check('Token nicht im State-Snapshot', !String(store['mahlzeit-state-v2'] ?? '').includes('geheim'));

// ---- Abhaken in der App → remove in HA ----
ha.calls = [];
state.checkedShopping.add(customKeyFor(krItem.id));
await reconcileJarvis();
check('Abhaken entfernt in HA', !ha.items.some((it) => it.uid === kr.uid), writes().join(','));

// ---- Verschmolzene Zutat: Haken am Registry-Key ----
state.checkedShopping.add('zwiebel');
await reconcileJarvis();
check('Verschmolzen abgehakt → in HA entfernt', !ha.items.some((it) => it.uid === zw.uid));

// ---- Ent-Haken → in HA wieder angelegt, neue uid zugeordnet ----
ha.calls = [];
state.checkedShopping.delete(customKeyFor(krItem.id));
await reconcileJarvis();
const readded = ha.find('Küchenrolle');
check('Ent-Haken legt wieder an', readded.length === 1, writes().join(','));
const krLink = loadJarvis().links.find((l) => l.itemId === krItem.id);
check('neue uid zugeordnet', krLink.status === 'open' && krLink.uid === readded[0]?.uid, JSON.stringify(krLink));
await pullJarvis();
check('wieder angelegter Eintrag nicht doppelt importiert', state.customItems.filter((i) => i.label === 'Küchenrolle').length === 1);

// ---- Sojamilch: offen + gleichnamig erledigt ----
ha.add('Sojamilch', 'completed');
const soja = ha.add('Sojamilch');
await pullJarvis();
const sojaItem = byLabel('Sojamilch');
check('Sojamilch importiert', !!sojaItem);
state.checkedShopping.add(customKeyFor(sojaItem.id));
await reconcileJarvis();
check('Sojamilch in HA entfernt', !ha.items.some((it) => it.uid === soja.uid));
state.checkedShopping.delete(customKeyFor(sojaItem.id));
await reconcileJarvis();
const sojaOpen = ha.find('Sojamilch');
const sojaLink = loadJarvis().links.find((l) => l.itemId === sojaItem.id);
check('Sojamilch: neue OFFENE uid zugeordnet, nicht die erledigte',
  sojaOpen.length === 1 && sojaLink.uid === sojaOpen[0].uid && sojaLink.status === 'open', JSON.stringify(sojaLink));

// ---- Loeschen in der App → remove in HA ----
removeCustomItem(sojaItem.id);
await reconcileJarvis();
check('Loeschen in App entfernt in HA', ha.find('Sojamilch').length === 0);
check('tote Zuordnung aufgeraeumt', !loadJarvis().links.some((l) => l.itemId === sojaItem.id));

// ---- Flugmodus: Abhaken wird nachgeholt ----
ha.offline = true;
state.checkedShopping.add(customKeyFor(krItem.id));
await reconcileJarvis();
check('offline: Eintrag bleibt in HA', ha.find('Küchenrolle').length === 1);
ha.offline = false;
await pullJarvis();
check('online: Abhaken nachgeholt', ha.find('Küchenrolle').length === 0);

// ---- Per Sprache geloescht / abgehakt → in der App, ohne Echo ----
state.checkedShopping.delete(customKeyFor(krItem.id));
await reconcileJarvis();                       // legt Küchenrolle wieder an
const milch = ha.add('Milch 2l');
await pullJarvis();
const milchItem = byLabel('Milch');
check('Milch importiert mit Menge', milchItem?.qty === '2 l');
ha.calls = [];
ha.items = ha.items.filter((it) => it.summary !== 'Milch 2l');      // per Sprache geloescht
ha.items.find((it) => it.summary === 'Küchenrolle' && it.status === 'needs_action').status = 'completed';
await pullJarvis();
await reconcileJarvis();
check('Sprach-Loeschung entfernt aus App', !byLabel('Milch'));
check('Sprach-Abhaken hakt in App ab', state.checkedShopping.has(customKeyFor(krItem.id)));
check('kein Echo nach HA', writes().length === 0, writes().join(','));

// ---- Selbst angelegte Zutaten nie anfassen ----
state.customItems.push({ id: 'own1', label: 'Klopapier', cat: 'sonstig', qty: '' });
state.checkedShopping.add(customKeyFor('own1'));
ha.calls = [];
await pullJarvis();
await reconcileJarvis();
check('eigene Zutat unberuehrt', !!byLabel('Klopapier') && writes().length === 0, writes().join(','));

// ---- Wieder gesagt, obwohl schon abgehakt → wieder offen, kein Sofort-Remove ----
const kr2 = ha.add('Küchenrolle');
await pullJarvis();
await reconcileJarvis();
check('erneuter Import oeffnet abgehakte Zutat', !state.checkedShopping.has(customKeyFor(krItem.id)));
check('neuer HA-Eintrag bleibt stehen', isOpenIn(kr2.uid));

// ---- Entfernen: wieder inaktiv ----
clearJarvis();
ha.calls = [];
await pullJarvis();
await reconcileJarvis();
check('nach Entfernen: kein Request', ha.calls.length === 0);
check('nach Entfernen: Key geloescht', !(JARVIS_STORAGE_KEY in store));

if (failures > 0) {
  console.error(`\n${failures} Fehler.`);
  process.exit(1);
}
console.log('\nAlle Jarvis-Simulationen gruen.');
