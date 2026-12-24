import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Plugin } from 'vite';

/** What the page sends when it remembers something, or with '' forgets it. */
export const REMEMBER = 'trinket:remember';

/**
 * Keeps what the toys remember in a file, for a window whose browser profile is
 * thrown away when it closes. run.py opens one of those, and names the file.
 *
 * The page is given the file's contents before anything else runs, and sends
 * each change as it is made. Only Trinket's own keys go either way.
 */
export function windowSettings(file: string | undefined): Plugin {
  let saved: Record<string, string> = {};
  let retry: NodeJS.Timeout | undefined;

  const ours = (key: unknown, value: unknown): boolean =>
    typeof key === 'string' && key.startsWith('trinket:') && typeof value === 'string';

  const load = (path: string): void => {
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    try {
      const entries = Object.entries(JSON.parse(text) as object);
      saved = Object.fromEntries(entries.filter(([key, value]) => ours(key, value)));
    } catch {
      // Not JSON, so there is nothing in it to bring back or to protect.
    }
  };

  const store = (path: string): void => {
    // Whole beside the old one, then over it in one move, so that there is a
    // good file at every moment.
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(`${path}.new`, `${JSON.stringify(saved, null, 2)}\n`);
    renameSync(`${path}.new`, path);
  };

  return {
    name: 'trinket:window-settings',
    apply: (_config, { command }) => command === 'serve' && Boolean(file),

    configureServer(server) {
      const path = file!;
      const { logger } = server.config;
      saved = {};
      try {
        load(path);
      } catch (error) {
        // It may still hold good settings, so nothing is written over it.
        logger.warn(`Could not read your settings, so changes will not be kept: ${String(error)}`);
        return;
      }

      const save = (attempt = 0): void => {
        clearTimeout(retry);
        try {
          store(path);
        } catch (error) {
          // On Windows a virus scanner can hold the file for a moment.
          if (attempt < 10) retry = setTimeout(() => save(attempt + 1), 100);
          else logger.warn(`Could not keep your settings: ${String(error)}`);
        }
      };

      server.ws.on(REMEMBER, (change: { key?: unknown; value?: unknown } | null) => {
        const { key, value } = change ?? {};
        if (!ours(key, value)) return;
        if (value === '') delete saved[key as string];
        else saved[key as string] = value as string;
        // At once and not in batches: run.py stops this server the moment the
        // window closes.
        save();
      });
    },

    transformIndexHtml() {
      const json = JSON.stringify(saved).replace(/</g, '\\u003c');
      return [
        {
          tag: 'script',
          injectTo: 'head-prepend',
          children: `try { for (const [key, value] of Object.entries(${json})) localStorage.setItem(key, value); } catch {}`,
        },
      ];
    },
  };
}
