// Tests fuer den Jarvis-Parser. Aufruf: `node src/jarvis/parse.test.mjs`.
// Exit != 0 bei Fehler.

import { parseEntry } from './parse.js';

let failures = 0;
function check(input, expected, description) {
  const got = parseEntry(input, description);
  const ok = got.name === expected.name && got.qty === expected.qty;
  const label = description ? `${input} [+ ${description}]` : input;
  if (ok) console.log('  OK  ', label, '→', JSON.stringify(got));
  else { failures++; console.error('  FAIL', label, '→', JSON.stringify(got), 'erwartet', JSON.stringify(expected)); }
}

// Beispiele aus der Feature-Beschreibung
check('2 l Milch', { name: 'Milch', qty: '2 l' });
check('Milch 2l', { name: 'Milch', qty: '2 l' });
check('500 g Hackfleisch', { name: 'Hackfleisch', qty: '500 g' });
check('3 Zwiebeln', { name: 'Zwiebeln', qty: '3' });
check('Sojamilch, 2 Liter', { name: 'Sojamilch', qty: '2 Liter' });
check('Küchenrolle', { name: 'Küchenrolle', qty: '' });

// description ergaenzt die Menge
check('Milch', { name: 'Milch', qty: '2 Packungen' }, '2 Packungen');
check('2 l Milch', { name: 'Milch', qty: '2 l laktosefrei' }, 'laktosefrei');

// Randfaelle
check('2l Milch', { name: 'Milch', qty: '2 l' });
check('3 Gurken', { name: 'Gurken', qty: '3' });           // "g" ist keine Einheit hier
check('2 Eier', { name: 'Eier', qty: '2' });
check('1,5 kg Kartoffeln', { name: 'Kartoffeln', qty: '1,5 kg' });
check('Kartoffeln 1,5 kg', { name: 'Kartoffeln', qty: '1,5 kg' });
check('2x Milch', { name: 'Milch', qty: '2' });
check('Milch 2x', { name: 'Milch', qty: '2' });
check('zwei Zwiebeln', { name: 'Zwiebeln', qty: '2' });
check('eine Packung Eier', { name: 'Eier', qty: '1 Packung' });
check('1 Bund Petersilie', { name: 'Petersilie', qty: '1 Bund' });
check('milch', { name: 'Milch', qty: '' });
check('  Klopapier  ', { name: 'Klopapier', qty: '' });
check('2 l', { name: '2 l', qty: '' });                      // nur Menge → nichts zerlegen
check('Tomaten, passiert', { name: 'Tomaten, passiert', qty: '' });
check('Gläser', { name: 'Gläser', qty: '' });

if (failures > 0) {
  console.error(`\n${failures} Fehler.`);
  process.exit(1);
}
console.log('\nAlle Parser-Tests gruen.');
