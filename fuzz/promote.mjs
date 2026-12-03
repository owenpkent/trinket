// Promotes a finished corpus merge into place without ever losing the old one.

/**
 * Replaces directory `final` with `fresh` without ever losing `final`: it is
 * moved to a backup first and put back if the rename of `fresh` fails. Returns
 * null on success, or the error that made the rename fail (after restoring).
 * `fs` is injectable so a test can simulate a failing rename.
 */
export function promoteDir(fresh, final, fs) {
  const backup = `${final}.bak-${process.pid}`;
  const hadOld = fs.existsSync(final);
  if (hadOld) fs.renameSync(final, backup);
  try {
    fs.renameSync(fresh, final);
  } catch (error) {
    if (hadOld) fs.renameSync(backup, final);
    fs.rmSync(fresh, { recursive: true, force: true });
    return error;
  }
  if (hadOld) fs.rmSync(backup, { recursive: true, force: true });
  return null;
}
