import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { resolveVersion } from './version';
import { localOmleJsConfig } from './localOmleJs';

const version = resolveVersion(__dirname);

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  ...localOmleJsConfig(__dirname),
  plugins: [
    react(),
    viteSingleFile(),
    {
      // The CLI, notebooks and local playground sync all read this copy.
      name: 'sync-python-viewer',
      writeBundle({ dir }) {
        if (!dir) return;
        const assets = join(__dirname, 'python/src/omle_viewer/static');
        mkdirSync(assets, { recursive: true });
        copyFileSync(join(dir, 'index.html'), join(assets, 'viewer.html'));
      },
    },
  ],
  build: {
    outDir: 'dist-singlefile',
    // Inline everything — no external asset references
    assetsInlineLimit: 100_000_000,
  },
});
