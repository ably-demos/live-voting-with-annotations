import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fileHash(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 8);
}

const cssHash = fileHash(path.join(root, 'public/styles/main.css'));
const adminHash = fileHash(path.join(root, 'dist/admin.js'));
const voterHash = fileHash(path.join(root, 'dist/voter.js'));
const presenterHash = fileHash(path.join(root, 'dist/presenter.js'));

// Each entry: [html file, [asset path, hash], ...]
const targets = [
  ['public/index.html',   { '/styles/main.css': cssHash, '/dist/voter.js':     voterHash }],
  ['public/admin.html',   { '/styles/main.css': cssHash, '/dist/admin.js':     adminHash }],
  ['public/present.html', { '/styles/main.css': cssHash, '/dist/presenter.js': presenterHash }],
];

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

for (const [relPath, assets] of targets) {
  const filePath = path.join(root, relPath);
  let html = fs.readFileSync(filePath, 'utf8');
  for (const [asset, hash] of Object.entries(assets)) {
    const pattern = new RegExp(`${escapeRegex(asset)}(\\?v=[a-z0-9]+)?`, 'g');
    html = html.replace(pattern, `${asset}?v=${hash}`);
  }
  fs.writeFileSync(filePath, html);
}

console.log(`Updated asset hashes: css=${cssHash} admin=${adminHash} voter=${voterHash} presenter=${presenterHash}`);
