import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'dist', 'index.html');
const dest = path.join(root, 'lib', 'spa-shell.html');

if (!fs.existsSync(src)) {
  console.error('Brak dist/index.html — najpierw buduje się aplikacja Vite.');
  process.exit(1);
}

fs.copyFileSync(src, dest);
