import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

// versionName aus android/app/build.gradle — dort wird sie beim Release
// gebumpt, also ist das die einzige Quelle. Angezeigt in den Einstellungen
// unter "Über". Fehlt die Datei, bleibt die Anzeige einfach leer.
function readAppVersion() {
  try {
    const gradle = readFileSync(new URL('./android/app/build.gradle', import.meta.url), 'utf8');
    return gradle.match(/versionName\s+"([^"]+)"/)?.[1] ?? '';
  } catch {
    return '';
  }
}

export default defineConfig({
  // Projekt-Root ist das aktuelle Verzeichnis
  root: '.',

  define: {
    __APP_VERSION__: JSON.stringify(readAppVersion()),
  },

  // Statische Assets aus public/ werden unverändert kopiert (ohne Hash)
  publicDir: 'public',

  build: {
    // Build-Output-Ordner (Capacitors webDir)
    outDir: 'www',
    // www/ leeren vor jedem Build
    emptyOutDir: true,
  },

  server: {
    // Fester Port erleichtert Bookmark im Browser
    port: 5173,
    // Auto-open des Standard-Browsers bei npm run dev
    open: true,
  },
});
