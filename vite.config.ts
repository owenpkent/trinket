import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { windowSettings } from './scripts/window-settings.ts';

// Tauri reads the built assets from dist/ and serves dev from this port.
export default defineConfig({
  base: './',
  clearScreen: false,
  // Set by run.py, and only for a window that cannot remember anything itself.
  plugins: [windowSettings(process.env.TRINKET_SETTINGS)],
  server: {
    port: 5173,
    strictPort: true,
    // Cargo owns this folder and locks files in it mid-build, which makes the
    // watcher fail with EBUSY. Tauri watches it for changes itself.
    watch: { ignored: ['**/src-tauri/**', '**/.trinket/**'] },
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
