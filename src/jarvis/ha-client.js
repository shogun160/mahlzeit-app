import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { ensureLocalNetwork } from '../native/local-network.js';

// Minimaler Client fuer die drei todo-Services der Home-Assistant-REST-API.
//
// Warum CapacitorHttp statt fetch: in der Android-WebView laeuft fetch gegen
// die Same-Origin-Policy, und HA schickt keine CORS-Header fuer fremde
// Origins. CapacitorHttp schickt den Request nativ (Java), dort gibt es kein
// CORS. Bewusst DIREKT aufgerufen statt per capacitor.config.json global
// eingeschaltet: das globale Enable wuerde auch alle bestehenden fetch-Aufrufe
// (Rezepte, Bilder) auf den nativen Weg umbiegen. Das Plugin ist im
// Capacitor-Kern immer registriert; der Config-Schalter steuert nur dieses
// Umbiegen.
//
// Im Browser (npm run dev) gibt es kein natives Plugin — dort normales fetch.
// Gegen HA klappt das nur, wenn HA die Dev-Origin per cors_allowed_origins
// erlaubt; fuer den Dev-Test reicht das.

const TIMEOUT_MS = 8000;

export class HaError extends Error {
  constructor(kind, status = 0) {
    super(kind);
    this.kind = kind;     // 'auth' | 'not-found' | 'http' | 'network' | 'permission'
    this.status = status;
  }
}

async function post(cfg, path, body) {
  const url = `${cfg.url}${path}`;
  const headers = {
    Authorization: `Bearer ${cfg.token}`,
    'Content-Type': 'application/json',
  };

  if (!(await ensureLocalNetwork(url).catch(() => true))) throw new HaError('permission');

  let status;
  let data;
  try {
    if (Capacitor.isNativePlatform()) {
      const res = await CapacitorHttp.request({
        url,
        method: 'POST',
        headers,
        data: body,
        connectTimeout: TIMEOUT_MS,
        readTimeout: TIMEOUT_MS,
        responseType: 'json',
      });
      status = res.status;
      data = res.data;
    } else {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });
        status = res.status;
        data = await res.json().catch(() => null);
      } finally {
        clearTimeout(timer);
      }
    }
  } catch {
    // Fehlerobjekt bewusst nicht weiterreichen/loggen: CapacitorHttp haengt
    // teils die Request-Optionen an, und die enthalten den Token.
    throw new HaError('network');
  }

  if (status === 401 || status === 403) throw new HaError('auth', status);
  if (status === 404) throw new HaError('not-found', status);
  if (status < 200 || status >= 300) throw new HaError('http', status);
  return data;
}

// Alle Eintraege (offen + erledigt). Rueckgabe: [{ uid, summary, status, description? }]
export async function getItems(cfg) {
  const data = await post(cfg, '/api/services/todo/get_items?return_response', {
    entity_id: cfg.entity,
  });
  const items = data?.service_response?.[cfg.entity]?.items;
  if (!Array.isArray(items)) throw new HaError('not-found');
  return items;
}

export async function removeItem(cfg, uid) {
  await post(cfg, '/api/services/todo/remove_item', { entity_id: cfg.entity, item: uid });
}

export async function addItem(cfg, summary) {
  await post(cfg, '/api/services/todo/add_item', { entity_id: cfg.entity, item: summary });
}

// Fehlermeldung fuer den manuellen Button. Der Auto-Abruf zeigt nie etwas.
export function errorMessage(err) {
  switch (err?.kind) {
    case 'auth': return 'Token ungültig oder ohne Berechtigung.';
    case 'not-found': return 'Liste nicht gefunden — Entität prüfen.';
    case 'permission': return 'Bitte in den App-Einstellungen „Geräte in der Nähe“ erlauben.';
    case 'network': return 'Home Assistant nicht erreichbar.';
    default: return `Fehler von Home Assistant${err?.status ? ` (${err.status})` : ''}.`;
  }
}
