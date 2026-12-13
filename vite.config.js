import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';

const git = (cmd, fallback) => {
  try { return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return fallback; }
};
const version = git('git describe --tags --always', 'dev');
const commit = git('git rev-parse --short HEAD', '—');
const date = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const info = { version, commit, date };

export default defineConfig({
  base: '/Escenarios3D/',
  define: { __APP_VERSION__: JSON.stringify(`${version} · ${commit} · ${date}`) },
  build: { chunkSizeWarningLimit: 1500, target: 'es2022' },
  plugins: [{
    name: 'version-json',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify(info, null, 2) + '\n' });
    },
  }],
});
