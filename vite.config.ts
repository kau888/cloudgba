import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Copies the compiled mGBA WebAssembly runtime files from node_modules into
 * public/mgba/ so the app bundles its own local copy with zero external runtime dependency.
 */
function copyMgbaAssets(): Plugin {
  const copyAssets = (rootDir: string) => {
    const srcDir = resolve(rootDir, 'node_modules/@thenick775/mgba-wasm/dist');
    const destDir = resolve(rootDir, 'public/mgba');
    if (!existsSync(srcDir)) return;

    mkdirSync(destDir, { recursive: true });
    for (const file of readdirSync(srcDir)) {
      if (
        file === 'mgba.js' ||
        file === 'mgba.wasm' ||
        file === 'mgba.data' ||
        file.endsWith('.worker.js') ||
        file.endsWith('.worker.mjs')
      ) {
        copyFileSync(resolve(srcDir, file), resolve(destDir, file));
      }
    }
  };

  return {
    name: 'copy-mgba-assets',
    configResolved(config) {
      copyAssets(config.root);
    },
    buildStart() {
      copyAssets(process.cwd());
    },
  };
}

const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'cross-origin',
};

export default defineConfig({
  base: './',
  plugins: [react(), copyMgbaAssets()],
  optimizeDeps: {
    exclude: ['@thenick775/mgba-wasm'],
  },
  server: {
    headers: isolationHeaders,
  },
  preview: {
    headers: isolationHeaders,
  },
});
