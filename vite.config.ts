import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Apache 2.0 asks that a copy of the license and the NOTICE go wherever the
// built app goes. They are read from the root so there is only one copy to keep,
// and named .txt so a static host shows them in the browser, not as a download.
const licenseFiles: Plugin = {
  name: 'license-files',
  generateBundle() {
    for (const name of ['LICENSE', 'NOTICE']) {
      this.emitFile({
        type: 'asset',
        fileName: `${name}.txt`,
        source: readFileSync(fileURLToPath(new URL(name, import.meta.url))),
      });
    }
  },
};

// Tauri reads the built assets from dist/ and serves dev from this port.
export default defineConfig({
  base: './',
  clearScreen: false,
  plugins: [licenseFiles],
  server: {
    port: 5173,
    strictPort: true,
    // Cargo owns this folder and locks files in it mid-build, which makes the
    // watcher fail with EBUSY. Tauri watches it for changes itself.
    watch: { ignored: ['**/src-tauri/**'] },
  },
  resolve: {
    alias: {
      '@sdk': fileURLToPath(new URL('./src/sdk/index.ts', import.meta.url)),
    },
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    sourcemap: true,
  },
});
