# Mahlzeit-App — Claude Context

## Was ist die App

Meal-Planner für die Woche: verteilt Gerichte auf 7 Tage, zeigt Rezepte/Zutaten, führt eine Einkaufsliste. Umgesetzt als Web-App, per Capacitor 9 als Android-APK verpackt. Solo-Projekt, primär für Android (iOS technisch möglich, aktuell nicht gebaut).

**Aktueller Status:** Rebuild abgeschlossen (PR #1, gemerged am 2026-07-26). `main` läuft auf der modularen Vite-Struktur (v2). Session-Handoffs unter [`docs/redesign/handoffs/`](docs/redesign/handoffs/) dokumentieren den Umbau, das ursprüngliche Rebuild-Design steht in [`docs/redesign/2026-07-25-rebuild-design.md`](docs/redesign/2026-07-25-rebuild-design.md).

## Nutzer

- Solo-Entwickler, kein professioneller Web-Dev
- Hobby-Projekt, keine kommerziellen Zeitdruck-Deadlines
- Web-Grundlagen (HTML/CSS/JS) sicher, aber wenig Erfahrung mit modernen Frameworks (Vue/React/etc.), Build-Tools (Vite/Webpack) und dem npm-Ökosystem
- Bevorzugt Erklärungen mit "Warum" statt nur "Was", vor allem bei neuen Konzepten
- Kommunikation auf Deutsch

## Kollaboration

- **Kurze, direkte Antworten.** Keine Zusammenfassungen dessen was gerade gemacht wurde — der Diff zeigt es
- **Bei mehreren Optionen:** klare Empfehlung + Trade-off in 2-3 Sätzen. Kein ausführlicher Vergleich, außer explizit angefragt
- **Vor destruktiven Aktionen** (git force-push, `rm -rf`, DB-Änderungen, `npm install` von großen Paketen): explizit Zustimmung holen
- **Neue technische Konzepte kurz einordnen** bevor Code kommt — z. B. "Vite ist ein Build-Tool, macht X, ersetzt Y". Nicht voraussetzen, dass alle Dev-Tools bekannt sind
- **Bei Unsicherheit lieber nachfragen** als raten — vor allem bei Architektur-Entscheidungen und Guardrails

## Landkarte

```
src/                        ← ES-Module (Single Source of Truth)
  main.js                   ← Bootstrap, App-Init
  state.js                  ← State + Persistenz (localStorage v2)
  data/                     ← dishes.json, ingredients.json, dishes.js
  dashboard/                ← Wochen-Übersicht, Cards, Selection-Toolbar
  dish-picker/              ← Gericht-Auswahl mit Filter-Chips + FLIP
  detail-sheet/             ← Rezept-Sheet (Zutaten, Makros, Steps)
  shopping-list/            ← Einkaufsliste, Progress, Done-Banner
  onboarding/               ← Wizard (Personen, Aktivität, Ziel, Kalorien, Theme)
  settings/                 ← Sheet mit Sections (Profil, Ziele, Erscheinungsbild…)
  nutrition/                ← Makro-Berechnung, Bedarfs-Balken
  nav/                      ← Header, View-Switch
  native/                   ← Capacitor-Bridges (Statusbar, Theme)
  util/                     ← Icons, DOM-Helper, etc.
styles/                     ← CSS (Material-3-Palette, Themen, Komponenten)
public/                     ← statische Assets (Icons, Logo, Dish-Bilder)
index.html                  ← minimales Skelett, Views werden zur Laufzeit gerendert
vite.config.js
www/                        ← Vite-Build-Output (npm run build)
android/                    ← Capacitor-generiert, meist nicht direkt editieren
  app/src/main/res/         ← Icons, Splash, styles.xml, strings.xml
  app/build.gradle          ← App-ID, Signing, SDK-Versionen, Flavors beta/stable
  keystore.properties       ← Signing-Zugangsdaten, nicht im git
releases/                   ← ausgelieferte APKs (Stables + aktuelle Beta), nicht im git
capacitor.config.json       ← App-ID, App-Name, Plugin-Config
```

**Kernkonzepte:**

- **State:** `state.js` hält Assignment (day → dishId), Selection, Portionen, Shopping-Progress, Profile (Kalorien-Ziele, Favoriten, Theme). Persistenz per localStorage-Key `mahlzeit-state-v2`, Auto-Save via Wrapper + `visibilitychange`.
- **Daten:** `data/dishes.json` (Rezepte) + `data/ingredients.json` (Zutaten-Registry). Zutaten werden per Key referenziert — Guardrail 8 zur Duplikat-Vermeidung.
- **Rendering:** Vanilla ES-Module, kein Framework. Views rendern per `render*()`-Funktion in ihren Container-DOMs, `main.js` orchestriert View-Switch.
- **Theming:** Material-3-Palette in `styles/`, Dark/Light via CSS-Variablen, Statusbar-Sync via `native/`.

## Standard-Workflow

```
Code in src/ oder styles/ ändern
  → npm run dev              # lokaler Vite-Dev-Server mit Hot Reload (Browser)
  → npm run build            # Vite baut nach www/
  → npx cap sync             # kopiert www/ in android/app/src/main/assets/public
  → APK bauen + nach releases/ kopieren (siehe unten)
  → auf Handy installieren (drüber-installieren reicht — gleicher Keystore)
```

**Zwei Kanäle als Product Flavors:** `beta` (App-ID `com.mahlzeit.myapp.beta`, Name „Mahlzeit Beta", versionName bekommt `-beta` angehängt) und `stable` (App-ID `com.mahlzeit.myapp`). Beide sind parallel auf demselben Gerät installierbar — für ein Beta-Update muss die stabile App also **nicht** deinstalliert werden.

**APK per CLI — was verteilt wird, ist immer ein Release-Build:**

```bash
cd android
JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ./gradlew assembleBetaRelease
#                                                                               ...oder assembleStableRelease

# Ergebnis: android/app/build/outputs/apk/beta/release/app-beta-release.apk
# Danach ZWINGEND nach releases/ kopieren, Namensschema mahlzeit-<versionName>-<flavor>.apk:
cd ..
cp android/app/build/outputs/apk/beta/release/app-beta-release.apk releases/mahlzeit-1.6.0-beta.apk
```

`releases/` ist die Ablage der ausgelieferten APKs und liegt bewusst **außerhalb der Git-Verwaltung** (16 MB pro Datei). Jede neue APK muss dorthin, sonst gilt sie als nicht ausgeliefert. Aufgehoben werden die Stables ab 1.6.0 und die aktuelle Beta; überholte Betas dürfen weg.

Release-Builds sind signiert (Keystore über `android/keystore.properties`), laufen durch ProGuard (`minifyEnabled`, `shrinkResources`) und sind dadurch ~16 MB statt ~20 MB. **`assembleDebug` ist nicht der Auslieferungsweg** — die Debug-APK ist unsigniert, ungeschrumpft und baut beide Flavors gleichzeitig.

Nach dem Bau verifizieren:

```bash
AAPT=$(ls "$HOME/Library/Android/sdk/build-tools/"*/aapt2 | tail -1)
"$AAPT" dump badging releases/mahlzeit-1.6.0-beta.apk | grep -E "^package|application-label:"
# erwartet: name='com.mahlzeit.myapp.beta' versionCode='30' versionName='1.6.0-beta'
```

Alternativ Android Studio: Build → Generate Signed App Bundle / APK → APK → Flavor + `release` wählen.

**Config-Änderungen:**
- App-Name: `android/app/src/main/res/values/strings.xml` + `capacitor.config.json`
- Statusbar/Plugins: `capacitor.config.json`
- Splash / Theme: `android/app/src/main/res/values/styles.xml`
- App-ID / SDK / Signing: `android/app/build.gradle`

## Release- und Git-Workflow

**Branch-Modell:**
- `main` = Stable, produktiv (was als APK-Release rausgeht)
- `beta` = Beta-Test-Kanal, sollte nie hinter `main` sein
- `<feature>` (z. B. `rezept-import`) = aktive Entwicklung
- Alte Feature-Branches (z. B. `multiuser`) = abgeschlossen, nicht mehr wechseln

**Release-Flow (streng in dieser Reihenfolge):**
1. Feature-Branch fertig entwickeln und live testen
2. Falls `beta` hinter `origin/main`: erst `main → beta` fast-forwarden
3. Feature-Branch → `beta` mergen (nur nach expliziter Ansage vom User)
4. Beta-APK bauen, testen
5. `beta → main` mergen (nach explizitem OK)
6. Stable-APK bauen

**Commit- und Push-Regeln:**
- **Nie committen ohne expliziten User-Auftrag.** Auch nicht „defensiv nach dem Fix". Bei größeren Fixes fragen: „Commit + Push?"
- **Push braucht dieselbe explizite Ansage** wie Commit. Ausnahme: wenn der User „commit + push" oder „mergen + pushen" in einem Auftrag sagt.
- **Nie force-push, nie `--no-verify`, nie `--no-edit` bei rebase.**
- **Commit-Style:** `type(scope): kurzbeschreibung` — Kleinschreibung, keine Umlaute im Text der Message (ae/oe/ue), kein Punkt am Ende, Deutsch. Beispiele: `fix(picker): neu-marker sichtbar`, `feat(recipe): adana-koefte (id 33)`.
- **Kleine Commits.** Ein Fix = ein Commit, keine Sammel-Commits mit gemischten Themen.

**Test-only Änderungen im Working-Copy:**
- Änderungen die nur für den Live-Test da sind (z. B. `remote-config.js` mit Feature-Branch-URL statt `main`) werden **nicht committed**. Kommentar mit `⚠️ TEMP FUER LIVE-TEST` markieren.
- Vor Branch-Switch oder APK-Bau: temp-Änderungen mit `git checkout -- <file>` zurücksetzen.

**Rezepte (`dishes.json`) brauchen explizite User-Bestätigung:**
- Bei neuen oder geänderten Rezepten (Zutaten, Portionsgrößen, Steps, Meta) **immer den vollständigen Entwurf vorzeigen** — kein „vermutlich passt schon"-Commit.
- Fragen wie „welcher Cut?", „welcher Reis?", „was kommt in den Dip?" bewusst offen ansprechen statt raten. Kleine Interpretationsspielräume (z. B. Gewürz-Grammatur bei „eine Prise") sind ok, größere Entscheidungen (Zutaten-Kandidaten, Marinaden-Split, Zubereitungs-Reihenfolge) müssen bestätigt werden.
- Erst nach explizitem „passt / commit / PR" wird gepusht — auch wenn der Validator lokal grün ist.

**APK-Bau:**
- **Nur nach expliziter Ansage „APK bauen".** Auch nach abgeschlossenem Test nicht automatisch.
- Vor Bau: Version-Bump in `android/app/build.gradle` mit User abstimmen (versionCode + versionName).
- Beta-APK aus `beta` (`assembleBetaRelease`), Stable-APK aus `main` (`assembleStableRelease`).
- Vor Bau prüfen: `remote-config.js` zeigt auf `main` (Prod-Content-URL), Working-Copy sauber.
- **Nach dem Bau nach `releases/` kopieren** — `mahlzeit-<versionName>-<flavor>.apk`. Der Bau gilt erst dann als fertig.

## Guardrails

Diese Regeln gelten übergreifend — nicht ändern ohne bewusste Rückfrage:

1. **UI-Strings deutsch, Du-Ansprache** — keine englischen Labels in der App-Oberfläche
2. **State-Storage-Key `mahlzeit-state-v2` unveränderlich ohne Migration** — sonst Datenverlust. Neue Felder einfach ergänzen
3. **Bilder als externe Dateien** — kein Base64-Inline in HTML/JS
4. **Package-ID `com.mahlzeit.myapp` unverändert** — Änderung = komplette Neuinstallation für Nutzer
5. **Kein Framework-Umbau** (Vue/React/Angular) ohne Rückfrage. Vanilla JS + Vite ist bewusste Wahl
6. **Statusbar-Farbe synchron halten** — `capacitor.config.json` (`EdgeToEdge.backgroundColor`) und CSS (`--md-sys-color-surface` bzw. aktives Theme) immer gemeinsam ändern
7. **Nach Änderungen zwingend `npm run build && npx cap sync`** — sonst landet nichts im Android-Projekt
8. **Zutaten-Wiederverwendung, keine Duplikate** — beim Anlegen/Ändern von Rezepten (`dishes.json`) IMMER zuerst im [`docs/zutaten-katalog.md`](docs/zutaten-katalog.md) nachschauen (auto-generierte Übersicht aller Zutaten mit Werten pro 100g). Nur neuen Key in `ingredients.json` anlegen, wenn die Zutat wirklich noch nicht existiert — auch verwandte Formen prüfen (z. B. „Petersilie" vs. „Petersilie glatt"). Bei Unit-Abweichung trotzdem die bestehende Zutat nutzen, wenn semantisch dieselbe. Nach Änderung an `ingredients.json`: `node scripts/zutaten-katalog.js` ausführen, damit die Übersicht aktuell bleibt.
9. **Touch-Targets ≥ 48 px** — bei Chip-Reihen über die Breite der ganzen Reihe erfüllt
10. **Keine Tests** (Solo-Projekt) — Node-Simulation für Randfälle wenn nötig

## Referenz

- **Zutaten-Katalog:** [`docs/zutaten-katalog.md`](docs/zutaten-katalog.md) — Übersicht aller Zutaten mit Werten pro 100g. Vor jedem neuen Rezept dort nachschauen.
- **Rebuild-Design-Doc:** [`docs/redesign/2026-07-25-rebuild-design.md`](docs/redesign/2026-07-25-rebuild-design.md)
- **Session-Handoffs:** [`docs/redesign/handoffs/`](docs/redesign/handoffs/) — lokal gepflegt, nicht im git-Tracking
- **Backlog:** [`docs/redesign/backlog.md`](docs/redesign/backlog.md)
- **Feature-Design-Docs:** [`docs/redesign/2026-07-26-kalender-export-design.md`](docs/redesign/2026-07-26-kalender-export-design.md), [`docs/redesign/2026-07-26-onboarding-design.md`](docs/redesign/2026-07-26-onboarding-design.md)
- **GitHub-Repo:** https://github.com/shogun160/mahlzeit-app
- **Capacitor-Version:** 9.2.1 mit `@capawesome/capacitor-android-edge-to-edge-support@9.0.0` (dafür `SystemBars.insetsHandling: disable` in `capacitor.config.json`)
- **Build-Werkzeuge:** Gradle 9.9.4, Android-Plugin 9.5.3. Gradle läuft mit dem Java aus Android Studio; das Java 21, das `@capacitor/filesystem` zum Übersetzen verlangt, holt es sich selbst nach `~/.gradle/jdks`
- **Android target SDK:** 37 (Android 17), minSdk 26 (Android 8). Zugriffe ins lokale Netz brauchen ab 37 die Berechtigung `ACCESS_LOCAL_NETWORK` — Abfrage über `src/native/local-network.js`
