#!/usr/bin/env node
/**
 * Regenerates server/src/utils/jewelsRules.js (CommonJS) from the client's
 * client/src/components/jewels/engine/slotRules.js, the single source of the slot maths.
 * Run from the repo root: node server/scripts/gen-jewels-rules.js
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '../..');
const src = fs.readFileSync(path.join(root, 'client/src/components/jewels/engine/slotRules.js'), 'utf8');
if (/^import /m.test(src)) throw new Error('slotRules.js must not import anything');
const names = [...src.matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]);
const header = `/**
 * GENERATED COPY of client/src/components/jewels/engine/slotRules.js (CommonJS). Do not edit by hand:
 * change the client file, then run node server/scripts/gen-jewels-rules.js.
 * jewelsRules.test.js fails if the two ever differ.
 */
`;
const body = src.replace(/^export /gm, '').replace(/^\/\*\*\n \* Jewels slot/, '/*\n * Jewels slot');
fs.writeFileSync(path.join(root, 'server/src/utils/jewelsRules.js'), `${header}${body}\nmodule.exports = { ${names.join(', ')} };\n`);
console.log(`jewelsRules.js written (${names.length} exports)`);
