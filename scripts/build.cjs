const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, 'build'), { recursive: true });
fs.copyFileSync(path.join(root, 'src/index.js'), path.join(root, 'build/index.js'));
