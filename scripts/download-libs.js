/**
 * download-libs.js
 * ----------------
 * Fallback script to download all bundled 3rd-party libraries and fonts
 * into renderer/libs/ and renderer/fonts/.
 *
 * Run with:  node scripts/download-libs.js
 *
 * This should NOT be needed for normal clones because the libs are committed
 * to the repo. Only use this if the libs/ folder is missing for some reason.
 */

const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const LIBS_DIR = path.join(ROOT, 'renderer', 'libs');
const FONTS_DIR = path.join(ROOT, 'renderer', 'fonts');

fs.mkdirSync(LIBS_DIR, { recursive: true });
fs.mkdirSync(FONTS_DIR, { recursive: true });

const DOWNLOADS = [
  // CSS
  { url: 'https://cdn.jsdelivr.net/npm/quill@2.0.2/dist/quill.snow.css',          out: path.join(LIBS_DIR, 'quill.snow.css') },
  { url: 'https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.8.0/styles/atom-one-dark.min.css', out: path.join(LIBS_DIR, 'atom-one-dark.css') },
  // JS libraries
  { url: 'https://cdn.jsdelivr.net/npm/quill@2.0.2/dist/quill.js',               out: path.join(LIBS_DIR, 'quill.js') },
  { url: 'https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.8.0/highlight.min.js', out: path.join(LIBS_DIR, 'highlight.min.js') },
  { url: 'https://unpkg.com/lucide@0.460.0/dist/umd/lucide.min.js',              out: path.join(LIBS_DIR, 'lucide.min.js') },
  { url: 'https://unpkg.com/fabric@5.3.0/dist/fabric.min.js',                    out: path.join(LIBS_DIR, 'fabric.min.js') },
  { url: 'https://unpkg.com/vis-network@9.1.9/dist/vis-network.min.js',          out: path.join(LIBS_DIR, 'vis-network.min.js') },
  { url: 'https://unpkg.com/marked@9.1.6/marked.min.js',                         out: path.join(LIBS_DIR, 'marked.min.js') },
  { url: 'https://unpkg.com/turndown@7.1.2/dist/turndown.js',                    out: path.join(LIBS_DIR, 'turndown.js') },
  { url: 'https://cdn.jsdelivr.net/npm/mermaid@10.9.3/dist/mermaid.min.js',      out: path.join(LIBS_DIR, 'mermaid.min.js') },
  // Font
  { url: 'https://fonts.gstatic.com/s/inter/v13/UcCO3FwrK3iLTeHuS_fvQtMwCp50KnMw2boKoduKmMEVuLyfAZ9hiJ-Ek-_EeA.woff2', out: path.join(FONTS_DIR, 'inter-variable.woff2') },
];

function download(url, dest) {
  return new Promise((resolve, reject) => {
    if (fs.existsSync(dest)) {
      console.log(`  ✓ Already exists: ${path.basename(dest)}`);
      return resolve();
    }

    const file = fs.createWriteStream(dest);
    const proto = url.startsWith('https') ? https : http;

    const req = proto.get(url, (res) => {
      if (res.statusCode === 301 || res.statusCode === 302) {
        // Follow redirect
        file.close();
        fs.unlinkSync(dest);
        download(res.headers.location, dest).then(resolve).catch(reject);
        return;
      }
      if (res.statusCode !== 200) {
        file.close();
        fs.unlinkSync(dest);
        return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
      }
      res.pipe(file);
      file.on('finish', () => {
        file.close();
        console.log(`  ↓ Downloaded: ${path.basename(dest)}`);
        resolve();
      });
    });

    req.on('error', (err) => {
      fs.unlinkSync(dest);
      reject(err);
    });
  });
}

async function main() {
  console.log('\n📦 Downloading bundled libraries for The Logs...\n');
  let ok = 0, fail = 0;
  for (const { url, out } of DOWNLOADS) {
    try {
      await download(url, out);
      ok++;
    } catch (err) {
      console.error(`  ✗ FAILED: ${path.basename(out)} — ${err.message}`);
      fail++;
    }
  }
  console.log(`\n✅ Done. ${ok} downloaded, ${fail} failed.\n`);
  if (fail > 0) process.exit(1);
}

main();
