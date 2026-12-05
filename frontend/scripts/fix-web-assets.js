// Cloudflare Pages never uploads folders named `node_modules`, but `expo export`
// puts icon fonts and library images under dist/assets/node_modules. Without this
// step every icon font 404s (Pages serves index.html instead) and icons vanish.
// Rename the folder to `vendor` and rewrite the paths in the exported files.
//
// Hashed bundles (/_expo/static/*) are cached for a year as immutable (see
// public/_headers). A bundle whose content we rewrite therefore gets a new
// hash in its file name, or browsers that saw the old one would keep it forever.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const dist = path.join(__dirname, '..', 'dist');
const from = path.join(dist, 'assets', 'node_modules');
const to = path.join(dist, 'assets', 'vendor');

if (!fs.existsSync(from)) {
  console.log('fix-web-assets: nothing to move');
  process.exit(0);
}
fs.rmSync(to, { recursive: true, force: true });
fs.renameSync(from, to);

const files = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (/\.(js|html|json|css)$/.test(entry.name)) files.push(p);
  }
};
walk(dist);

// 1. Rewrite asset paths; remember which hashed bundles changed.
const renames = new Map(); // old basename -> new basename
for (const p of files) {
  const src = fs.readFileSync(p, 'utf8');
  const out = src.split('/assets/node_modules/').join('/assets/vendor/');
  if (out === src) continue;
  fs.writeFileSync(p, out);
  const name = path.basename(p);
  const m = name.match(/^(.*-)([0-9a-f]{32})(\.\w+)$/);
  if (m) {
    const hash = crypto.createHash('md5').update(out).digest('hex');
    const next = m[1] + hash + m[3];
    fs.renameSync(p, path.join(path.dirname(p), next));
    renames.set(name, next);
  }
}

// 2. Point every reference (index.html, other bundles, maps) at the new names.
files.length = 0;
walk(dist);
for (const p of files) {
  let src = fs.readFileSync(p, 'utf8');
  let out = src;
  for (const [a, b] of renames) out = out.split(a).join(b);
  if (out !== src) fs.writeFileSync(p, out);
}
console.log(`fix-web-assets: moved assets/node_modules -> assets/vendor, re-hashed ${renames.size} bundle(s)`);
