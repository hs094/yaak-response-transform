const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, 'build'), { recursive: true });
for (const file of ['index.js', 'actions.js']) fs.copyFileSync(path.join(root, 'src', file), path.join(root, 'build', file));
