// Packs the recordings in this folder into js/sounds.js, so the game also works
// when index.html is opened straight from disk. Run: node sounds/build.js
const fs = require('fs'), path = require('path'), d = __dirname;
const L = fs.readdirSync(d).filter(f => f.endsWith('.mp3')).map(f => `  ${path.basename(f, '.mp3')}: '${fs.readFileSync(path.join(d, f)).toString('base64')}',`);
fs.writeFileSync(path.join(d, '../js/sounds.js'), `/* Made by sounds/build.js from sounds/*.mp3. Do not edit by hand. */\nwindow.RECORDINGS = {\n${L.join('\n')}\n};\n`);
