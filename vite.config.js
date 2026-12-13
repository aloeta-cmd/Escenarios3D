import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';

const git = (cmd, fallback) => {
  try { return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return fallback; }
};
const version = git('git describe --tags --always', 'dev');
const commit = git('git rev-parse --short HEAD', '—');
const date = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const info = { version, commit, date };

/** Lista recursiva de archivos (rutas relativas a root). */
const walk = (dir, root = dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? walk(p, root) : [relative(root, p).split('\\').join('/')];
});

/** Genera sw.js: caché del build versionada con git describe y caché de recursos por contenido. */
const serviceWorker = () => ({
  name: 'service-worker',
  apply: 'build',
  generateBundle(_opts, bundle) {
    const built = Object.keys(bundle).filter((f) => /\.(js|css)$/.test(f));
    const pub = walk('public').filter((f) => /^(icons|assets\/thumbs)\//.test(f) || f === 'manifest.webmanifest');
    const precache = ['index.html', ...built, ...pub];
    const h = createHash('sha1');
    for (const f of walk('public/assets')) h.update(f + ':' + statSync(join('public/assets', f)).size + ';');
    const sw = readFileSync('src/pwa/sw-template.js', 'utf8')
      .replace('__VERSION__', `${version}-${commit}`)
      .replace('__ASSETS_HASH__', h.digest('hex').slice(0, 10))
      .replace('__PRECACHE__', JSON.stringify(precache));
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw });
  },
});

export default defineConfig({
  base: '/Escenarios3D/',
  define: { __APP_VERSION__: JSON.stringify(`${version} · ${commit} · ${date}`) },
  build: { chunkSizeWarningLimit: 1500, target: 'es2022' },
  plugins: [serviceWorker(), {
    name: 'version-json',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify(info, null, 2) + '\n' });
    },
  }],
});
