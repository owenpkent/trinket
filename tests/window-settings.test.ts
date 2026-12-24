import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HtmlTagDescriptor, ViteDevServer } from 'vite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REMEMBER, windowSettings } from '../scripts/window-settings';

describe('the settings file behind the window run.py opens', () => {
  let folder: string;
  let file: string;
  beforeEach(() => {
    folder = fs.mkdtempSync(join(tmpdir(), 'trinket-test-'));
    file = join(folder, 'kept', 'settings.json');
  });
  afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

  /** One launch: what its page starts with, and a way for the page to send a change. */
  const launch = () => {
    const plugin = windowSettings(file);
    const warnings: string[] = [];
    let listener: ((change: unknown) => void) | undefined;
    (plugin.configureServer as (server: ViteDevServer) => void)({
      config: { logger: { warn: (text: string) => warnings.push(text) } },
      ws: {
        on: (event: string, handler: (change: unknown) => void) => {
          if (event === REMEMBER) listener = handler;
        },
      },
    } as unknown as ViteDevServer);
    const page = (): Record<string, string> => {
      const [tag] = (plugin.transformIndexHtml as () => HtmlTagDescriptor[])();
      const stored: Record<string, string> = {};
      const localStorage = { setItem: (key: string, value: string) => (stored[key] = value) };
      expect(tag.children).not.toContain('<');
      new Function('localStorage', tag.children as string)(localStorage);
      return stored;
    };
    const send = (key: unknown, value: unknown): void => listener?.({ key, value });
    return { page, send, warnings };
  };

  it('gives the next window what the last one remembered', () => {
    const first = launch();
    expect(first.page()).toEqual({});
    first.send('trinket:last-toy', 'spinner');
    first.send('trinket:a', '1');
    first.send('trinket:b', '"</script>"');
    first.send('trinket:a', '');
    const next = launch();
    expect(next.page()).toEqual({ 'trinket:last-toy': 'spinner', 'trinket:b': '"</script>"' });
    expect(next.warnings).toEqual([]);
  });

  it('keeps nothing that is not its own to keep', () => {
    const first = launch();
    first.send('trinket:a', '1');
    first.send('theirs', '1');
    first.send('trinket:b', 2);
    first.send(undefined, undefined);
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ 'trinket:a': '1' });
    fs.writeFileSync(file, '{"theirs": "1", "trinket:a": "1", "trinket:b": 2}');
    expect(launch().page()).toEqual({ 'trinket:a': '1' });
  });

  it('starts again from a file that is damaged', () => {
    launch().send('trinket:a', '1');
    for (const text of ['', '{', 'null', '[1]']) {
      fs.writeFileSync(file, text);
      expect(launch().page()).toEqual({});
    }
    launch().send('trinket:a', '2');
    expect(launch().page()).toEqual({ 'trinket:a': '2' });
  });

  it('does not write over settings that it could not read', () => {
    // A folder where the file should be: there, and not readable.
    fs.mkdirSync(file, { recursive: true });
    const run = launch();
    expect(run.page()).toEqual({});
    run.send('trinket:a', '1');
    expect(run.warnings.join()).toContain('Could not read your settings');
    expect(fs.readdirSync(join(folder, 'kept'))).toEqual(['settings.json']);
  });

  it('keeps the last good file when a save fails, and tries again', () => {
    vi.useFakeTimers();
    try {
      const run = launch();
      run.send('trinket:a', '1');
      // A folder in the way of the new file makes writing it fail.
      fs.mkdirSync(`${file}.new`);
      run.send('trinket:a', '2');
      expect(launch().page()).toEqual({ 'trinket:a': '1' });
      fs.rmdirSync(`${file}.new`);
      vi.advanceTimersByTime(100);
      expect(launch().page()).toEqual({ 'trinket:a': '2' });
      expect(run.warnings).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});
