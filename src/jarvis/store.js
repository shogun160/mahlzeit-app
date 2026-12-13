// Jarvis-Speicher: Konfiguration + Zuordnungen fuer den Home-Assistant-Import.
//
// Eigener localStorage-Key statt eines Felds im State-Snapshot: saveState()
// landet in Profil-Teilen, Export und Backups — der HA-Token darf dort nie
// auftauchen. Getrennt gespeichert kann ihn keiner dieser Wege mitnehmen.
//
// Form:
// {
//   unlocked: true,                 // versteckter Abschnitt freigeschaltet
//   url, entity, token,             // Verbindung (alle drei = konfiguriert)
//   links: [{ uid, itemId, summary, status }],
// }
//
// status einer Zuordnung:
//   'open'     — uid steht offen in HA und zeigt auf customItems[itemId]
//   'removed'  — die App hat den HA-Eintrag entfernt (abgehakt/geloescht);
//                summary wird fuer ein Wieder-Anlegen beim Ent-Haken gemerkt
//   'readding' — add_item ist raus, die neue uid aber noch nicht eindeutig
//                ermittelt (uid = null); wird beim naechsten Abruf aufgeloest

export const JARVIS_STORAGE_KEY = 'mahlzeit-jarvis-v1';
export const DEFAULT_ENTITY = 'todo.shopping_list';

function empty() {
  return { unlocked: false, url: '', entity: DEFAULT_ENTITY, token: '', links: [] };
}

let cache = null;

export function loadJarvis() {
  if (cache) return cache;
  cache = empty();
  try {
    const raw = localStorage.getItem(JARVIS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      cache = {
        ...cache,
        ...parsed,
        links: Array.isArray(parsed.links) ? parsed.links : [],
      };
    }
  } catch {
    // Kaputtes JSON → wie unkonfiguriert. Kein Log: koennte den Token enthalten.
  }
  return cache;
}

export function saveJarvis() {
  if (!cache) return;
  try {
    localStorage.setItem(JARVIS_STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // Speicher voll o. ae. — beim naechsten Speichern erneut versucht.
  }
}

// Ohne alle drei Angaben passiert nichts: kein Request, kein Abgleich.
export function isJarvisConfigured() {
  const j = loadJarvis();
  return !!(j.url && j.entity && j.token);
}

export function isJarvisUnlocked() {
  return loadJarvis().unlocked === true;
}

export function unlockJarvis() {
  loadJarvis().unlocked = true;
  saveJarvis();
}

export function setJarvisConfig({ url, entity, token }) {
  const j = loadJarvis();
  j.url = String(url ?? '').trim().replace(/\/+$/, '');
  j.entity = String(entity ?? '').trim() || DEFAULT_ENTITY;
  // Leeres Token-Feld heisst "nicht geaendert" — das Feld zeigt den
  // gespeicherten Token nie an, also kommt er auch nicht zurueck.
  if (token) j.token = String(token).trim();
  saveJarvis();
}

// "Entfernen": alles weg, inklusive Freischaltung. Danach ist das Feature
// wieder unsichtbar und vollstaendig inaktiv.
export function clearJarvis() {
  cache = empty();
  try { localStorage.removeItem(JARVIS_STORAGE_KEY); } catch { /* egal */ }
}
