/**
 * The toy id a location hash points at, or '' for the shelf.
 *
 * The hash comes from whatever link opened Trinket, so this is the one place
 * the shell reads input it did not produce. It stays a pure function of the
 * string so the fuzzer can drive it directly (fuzz/targets/route.fuzz.ts).
 */
export function routeId(hash: string): string {
  return hash.replace(/^#\/?/, '').trim();
}
