// Writes build/icon.png (512 px) for electron-builder, which turns it into the exe / installer
// icon. The icon itself is drawn in code (main/icon.js); runs before `npm run build:win`.
const fs = require('fs');
const path = require('path');
const { iconPng } = require('../main/icon');

const out = path.join(__dirname, '..', 'build', 'icon.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, iconPng(512));
console.log(`icon → ${path.relative(process.cwd(), out)}`);
