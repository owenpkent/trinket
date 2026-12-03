import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { promoteDir } from './promote.mjs';

describe('promoteDir', () => {
  const fs = { existsSync, renameSync, rmSync };
  const setup = () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'promote-'));
    const final = path.join(dir, 'final');
    const fresh = path.join(dir, 'fresh');
    mkdirSync(final);
    mkdirSync(fresh);
    writeFileSync(path.join(final, 'old'), 'old');
    writeFileSync(path.join(fresh, 'new'), 'new');
    return { dir, final, fresh };
  };

  it('replaces the old directory and removes the backup', () => {
    const { dir, final, fresh } = setup();
    expect(promoteDir(fresh, final, fs)).toBeNull();
    expect(readdirSync(final)).toEqual(['new']);
    expect(readdirSync(dir)).toEqual(['final']);
    rmSync(dir, { recursive: true, force: true });
  });

  it('keeps the old directory when the rename of the new one fails', () => {
    const { dir, final, fresh } = setup();
    const failing = {
      ...fs,
      renameSync: (from, to) => {
        if (from === fresh) throw new Error('EPERM');
        renameSync(from, to);
      },
    };
    expect(promoteDir(fresh, final, failing)?.message).toBe('EPERM');
    expect(readFileSync(path.join(final, 'old'), 'utf8')).toBe('old');
    expect(readdirSync(dir)).toEqual(['final']);
    rmSync(dir, { recursive: true, force: true });
  });
});
