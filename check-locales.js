// Locale parity check: every joinfs-map-<lang>.json must have exactly the keys and {placeholders} of the EN
// dictionary in joinfs-map.js.  Usage: node check-locales.js   (exit code 1 on any mismatch)
'use strict';
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, 'joinfs-map.js'), 'utf8');
const EN = new Function('return ' + /const EN = (\{[\s\S]*?\n  \});/.exec(src)[1])();
const LOCALES = /const LOCALES = \[([^\]]*)\]/.exec(src)[1].match(/'(\w+)'/g).map(s => s.slice(1, -1)).filter(l => l !== 'en');
const holders = s => (s.match(/\{\w+\}/g) || []).sort().join();

let bad = 0;
for (const lang of LOCALES) {
  const file = path.join(__dirname, `joinfs-map-${lang}.json`);
  if (!fs.existsSync(file)) { console.error(`${lang}: file missing`); bad++; continue; }
  const dict = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const k of Object.keys(EN)) {
    if (!(k in dict)) { console.error(`${lang}: missing key ${k}`); bad++; }
    else if (holders(dict[k]) !== holders(EN[k])) { console.error(`${lang}: placeholders differ in ${k}`); bad++; }
  }
  for (const k of Object.keys(dict)) if (!(k in EN)) { console.error(`${lang}: extra key ${k}`); bad++; }
}
console.log(bad ? `${bad} problem(s)` : `all ${LOCALES.length} locales match EN (${Object.keys(EN).length} keys)`);
process.exit(bad ? 1 : 0);
