import { getToy } from '../../src/sdk/registry';
import { routeId } from '../../src/shell/route';

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// The URL hash from whatever link opened Trinket. Total by design: no input may
// throw, and a kebab-case toy id must survive the round trip unchanged.
export function fuzz(data: Uint8Array): void {
  const hash = new TextDecoder().decode(data);
  const id = routeId(hash);
  if (typeof id !== 'string') throw new Error('routeId did not return a string');
  if (id !== id.trim()) throw new Error(`routeId left whitespace on ${JSON.stringify(id)}`);
  // No toys are registered in the harness, so nothing may resolve, and keys
  // such as __proto__ or constructor must not leak through the lookup.
  if (getToy(id) !== undefined) throw new Error(`getToy found ${JSON.stringify(id)}`);

  // Any kebab-case id, with or without the slash, comes back as itself.
  if (KEBAB.test(hash)) {
    if (routeId('#/' + hash) !== hash) throw new Error(`#/ round trip failed for ${hash}`);
    if (routeId('#' + hash) !== hash) throw new Error(`# round trip failed for ${hash}`);
  }
  const bare = hash.replace(/^#\/?/, '');
  if (KEBAB.test(bare) && id !== bare) throw new Error(`kebab id changed: ${bare} -> ${id}`);
}
