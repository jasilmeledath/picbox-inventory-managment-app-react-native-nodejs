// Cloudflare Pages never uploads folders named `node_modules`, but `expo export`
// puts icon fonts and library images under dist/assets/node_modules. Without this
// step every icon font 404s (Pages serves index.html instead) and icons vanish.
// Rename the folder to `vendor` and rewrite the paths in the exported files.
const fs = require('fs');
const path = require('path');

const dist = path.join(__dirname, '..', 'dist');
const from = path.join(dist, 'assets', 'node_modules');
const to = path.join(dist, 'assets', 'vendor');

if (!fs.existsSync(from)) {
  console.log('fix-web-assets: nothing to move');
  process.exit(0);
}
fs.rmSync(to, { recursive: true, force: true });
fs.renameSync(from, to);

let rewritten = 0;
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (/\.(js|html|json|css)$/.test(entry.name)) {
      const src = fs.readFileSync(p, 'utf8');
      const out = src.split('/assets/node_modules/').join('/assets/vendor/');
      if (out !== src) {
        fs.writeFileSync(p, out);
        rewritten++;
      }
    }
  }
};
walk(dist);
console.log(`fix-web-assets: moved assets/node_modules -> assets/vendor, rewrote ${rewritten} file(s)`);
