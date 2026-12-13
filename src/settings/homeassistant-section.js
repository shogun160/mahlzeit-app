// Versteckter Abschnitt "Home Assistant" im Settings-Sheet (Jarvis-Import).
//
// Erscheint erst nach Long-Press auf die Versionsanzeige (siehe render.js).
// Ohne Freischaltung rendert hier nichts — fuer alle anderen Nutzer gibt es
// keinen sichtbaren Unterschied.
//
// Der Token wird nie angezeigt: das Passwortfeld bleibt leer, ein gespeicherter
// Token zeigt sich nur als Platzhalter. Leeres Feld beim Speichern = Token
// unveraendert.

import { escapeHtml } from '../util/escape.js';
import {
  loadJarvis,
  setJarvisConfig,
  clearJarvis,
  isJarvisConfigured,
  isInsecureHaUrl,
  DEFAULT_ENTITY,
} from '../jarvis/store.js';
import { getItems, errorMessage } from '../jarvis/ha-client.js';
import { pullJarvis } from '../jarvis/sync.js';

export function buildHomeAssistantSummary() {
  return isJarvisConfigured() ? 'verbunden' : 'nicht eingerichtet';
}

export function renderHomeAssistantSectionBody() {
  const j = loadJarvis();
  const configured = isJarvisConfigured();
  return `
    <div class="ha-form">
      <p class="ha-form__hint">Einträge deiner Home-Assistant-Einkaufsliste landen automatisch hier in der Liste. Abhaken oder Löschen in der App entfernt sie dort.</p>
      <label class="ha-form__field">
        <span class="ha-form__label">HA-URL</span>
        <input class="ha-form__input" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false"
               placeholder="https://homeassistant.local:8123"
               value="${escapeHtml(j.url)}" data-ha-field="url" />
      </label>
      <label class="ha-form__field">
        <span class="ha-form__label">Listen-Entität</span>
        <input class="ha-form__input" type="text" autocomplete="off" autocapitalize="off" spellcheck="false"
               placeholder="${DEFAULT_ENTITY}"
               value="${escapeHtml(j.entity || DEFAULT_ENTITY)}" data-ha-field="entity" />
      </label>
      <label class="ha-form__field">
        <span class="ha-form__label">Token</span>
        <input class="ha-form__input" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"
               placeholder="${j.token ? '•••••••• (gespeichert)' : 'Long-Lived Access Token'}"
               value="" data-ha-field="token" />
      </label>
      <div class="ha-form__actions">
        <button class="settings-action-btn" type="button" data-action="ha-test">Verbindung testen</button>
        <button class="settings-action-btn" type="button" data-action="ha-pull" ${configured ? '' : 'disabled'}>Jetzt abholen</button>
        <button class="settings-action-btn ha-form__remove" type="button" data-action="ha-remove">Entfernen</button>
      </div>
    </div>
  `;
}

// onToast: Meldung zeigen. onRemoved: Sheet neu zeichnen (Abschnitt weg).
// onSummary: Section-Summary aktualisieren.
export function wireHomeAssistantSection(rootEl, { onToast, onRemoved, onSummary }) {
  const body = rootEl.querySelector('[data-section-body="homeassistant"]');
  if (!body) return;

  const field = (name) => body.querySelector(`[data-ha-field="${name}"]`);
  const pullBtn = body.querySelector('[data-action="ha-pull"]');

  // Speichert die Felder. Token-Feld danach leeren, damit er nicht im DOM
  // stehen bleibt — der Platzhalter zeigt, dass einer gespeichert ist.
  const save = () => {
    const tokenInput = field('token');
    setJarvisConfig({
      url: field('url')?.value,
      entity: field('entity')?.value,
      token: tokenInput?.value,
    });
    // Normalisierte Adresse ins Feld zurueckschreiben, damit sichtbar ist,
    // was tatsaechlich benutzt wird.
    const urlInput = field('url');
    const savedUrl = loadJarvis().url;
    if (urlInput && urlInput.value !== savedUrl) urlInput.value = savedUrl;
    if (tokenInput && tokenInput.value) {
      tokenInput.value = '';
      tokenInput.placeholder = '•••••••• (gespeichert)';
    }
    if (pullBtn) pullBtn.disabled = !isJarvisConfigured();
    onSummary();
  };

  body.querySelectorAll('[data-ha-field]').forEach((input) => {
    input.addEventListener('change', () => {
      save();
      if (input.dataset.haField === 'url') warnIfInsecure();
    });
  });

  // Android laesst unverschluesseltes http in der App nicht durch — ohne
  // Hinweis bliebe nur ein ratloses "nicht erreichbar".
  const warnIfInsecure = () => {
    if (isInsecureHaUrl(loadJarvis().url)) {
      onToast('Hinweis: http:// wird von Android blockiert. Nutze https://.', { duration: 4000 });
    }
  };

  const busy = (btn, on) => {
    if (!btn) return;
    btn.disabled = on;
    btn.classList.toggle('is-busy', on);
  };

  body.querySelector('[data-action="ha-test"]')?.addEventListener('click', async (ev) => {
    save();
    if (!isJarvisConfigured()) {
      onToast('Bitte URL, Entität und Token ausfüllen.');
      return;
    }
    const btn = ev.currentTarget;
    busy(btn, true);
    try {
      const j = loadJarvis();
      const items = await getItems({ url: j.url, entity: j.entity, token: j.token });
      const open = items.filter((it) => it.status === 'needs_action').length;
      onToast(`Verbindung ok · ${open} ${open === 1 ? 'offener Eintrag' : 'offene Einträge'}`);
    } catch (err) {
      onToast(isInsecureHaUrl(loadJarvis().url)
        ? `${errorMessage(err)} http:// wird von Android blockiert — nutze https://.`
        : errorMessage(err), { duration: 4000 });
    } finally {
      busy(btn, false);
    }
  });

  pullBtn?.addEventListener('click', async () => {
    save();
    if (!isJarvisConfigured()) return;
    busy(pullBtn, true);
    try {
      const n = await pullJarvis({ manual: true });
      onToast(n === 0 ? 'Keine neuen Einträge' : `${n} ${n === 1 ? 'Eintrag' : 'Einträge'} übernommen`);
    } catch (err) {
      onToast(errorMessage(err));
    } finally {
      busy(pullBtn, false);
      pullBtn.disabled = !isJarvisConfigured();
    }
  });

  body.querySelector('[data-action="ha-remove"]')?.addEventListener('click', () => {
    clearJarvis();
    onToast('Home Assistant entfernt');
    onRemoved();
  });
}
