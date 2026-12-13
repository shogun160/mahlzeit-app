// Zerlegt einen Eintrag der Home-Assistant-Einkaufsliste in Name und Menge.
//
// Reine Funktion ohne Imports, damit sie sich in Node testen laesst
// (parse.test.mjs). Was per Sprache auf der HA-Liste landet, ist freier Text:
// "2 l Milch", "Milch 2l", "Sojamilch, 2 Liter", "Küchenrolle". Die Menge kann
// vorne oder hinten stehen, mit oder ohne Einheit, mit oder ohne Komma.
//
// Bewusst konservativ: lieber keine Menge erkennen als einen Teil des Namens
// als Einheit abschneiden. Deshalb muss eine Einheit als ganzes Wort dastehen
// ("3 Gurken" → kein "g"), und ohne Ziffer gibt es keine Menge.

// Einheiten, die als Wort hinter einer Zahl stehen duerfen. Laengere Formen
// zuerst, damit "Liter" nicht als "l" + Rest "iter" erkannt wird.
const UNITS = [
  'kilogramm', 'gramm', 'milliliter', 'liter', 'kg', 'mg', 'ml', 'cl', 'dl', 'g', 'l',
  'stück', 'stueck', 'stk',
  'packungen', 'packung', 'packs', 'pack', 'pckg', 'pck', 'pkg',
  'dosen', 'dose', 'flaschen', 'flasche', 'gläser', 'glaeser', 'glas',
  'becher', 'beutel', 'tüten', 'tuete', 'tüte', 'tueten', 'bund',
  'scheiben', 'scheibe', 'rollen', 'rolle', 'tafeln', 'tafel', 'kisten', 'kiste',
  'köpfe', 'koepfe', 'kopf', 'netze', 'netz', 'el', 'tl', 'prisen', 'prise',
];

// Zahlwoerter, die Sprachassistenten gern ausschreiben ("zwei Zwiebeln").
// "ein/eine/einen" nur am Anfang und nur zusammen mit einem Namen — als
// alleinstehendes Wort waere es ein Name.
const NUMBER_WORDS = {
  ein: '1', eine: '1', einen: '1', zwei: '2', drei: '3', vier: '4', fünf: '5', fuenf: '5',
  sechs: '6', sieben: '7', acht: '8', neun: '9', zehn: '10', elf: '11', zwölf: '12', zwoelf: '12',
};

const UNIT_RE = UNITS.join('|');
// Zahl: 2 · 2,5 · 0.5 · 1/2 · ½. Optional ein "x" als Multiplikator ("2x").
const NUM_RE = '(?:\\d+(?:[.,]\\d+)?(?:\\s*\\/\\s*\\d+)?|[½¼¾])';
// Laengste zuerst, sonst gewinnt "ein" vor "eine". Ein Zahlwort muss als
// eigenes Wort dastehen ("Einkaufstasche" ist keine Menge).
const WORD_RE = `(?:${Object.keys(NUMBER_WORDS).sort((a, b) => b.length - a.length).join('|')})(?=\\s)`;
const ONLY_UNIT = new RegExp(`^(?:${UNIT_RE})\\.?$`, 'iu');

// Menge vorne: "2 l Milch", "2l Milch", "500 g Hackfleisch", "3 Zwiebeln", "2x Milch".
const FRONT = new RegExp(
  `^(${NUM_RE}|${WORD_RE})\\s*(?:x\\s+|x(?=\\d)|(${UNIT_RE})\\.?(?=[\\s,]|$))?[\\s,]*(.+)$`,
  'iu',
);
// Menge hinten: "Milch 2l", "Sojamilch, 2 Liter", "Eier x 10", "Milch 2x".
const BACK = new RegExp(
  `^(.+?)[\\s,]+(?:x\\s*)?(${NUM_RE})\\s*(?:x|(${UNIT_RE})\\.?)?$`,
  'iu',
);

function clean(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function formatQty(num, unit) {
  return unit ? `${num} ${unit}` : num;
}

// Erster Buchstabe gross: Sprachassistenten liefern oft "milch". Rest bleibt,
// wie er ist ("iPhone-Kabel" soll nicht zu "Iphone-kabel" werden).
function capitalize(value) {
  return value ? value.charAt(0).toLocaleUpperCase('de') + value.slice(1) : value;
}

// Rueckgabe: { name, qty } — qty ist '' ohne erkennbare Menge.
export function parseEntry(summary, description = '') {
  const text = clean(summary).replace(/[,;]+$/, '');
  const extra = clean(description);
  let name = text;
  let qty = '';

  const front = text.match(FRONT);
  const back = !front ? text.match(BACK) : null;

  if (front) {
    const [, rawNum, unit, rest] = front;
    const word = NUMBER_WORDS[rawNum.toLowerCase()];
    // "eine" ohne Einheit ist ein Artikel ("eine Gurke") — als Menge "1"
    // trotzdem richtig, der Name verliert den Artikel.
    name = rest;
    qty = formatQty(word ?? rawNum.replace(/\s+/g, ''), unit);
  } else if (back) {
    const [, rest, num, unit] = back;
    name = rest;
    qty = formatQty(num.replace(/\s+/g, ''), unit);
  }

  name = clean(name).replace(/^[,;]+|[,;]+$/g, '').trim();
  // Ohne Namen (z. B. nur "2 l") ist die Zerlegung sinnlos — dann den ganzen
  // Text als Namen behalten.
  if (!name || ONLY_UNIT.test(name)) {
    name = text;
    qty = '';
  }

  if (extra) qty = qty ? `${qty} ${extra}` : extra;

  return { name: capitalize(name), qty };
}
