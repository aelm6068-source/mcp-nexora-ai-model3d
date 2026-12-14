const MASK_64 = (1n << 64n) - 1n;

/** Stable, non-cryptographic scene fingerprint for replay parity checks. */
export function hashSceneState(value: unknown): string {
  const text = JSON.stringify(value);
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= BigInt(text.charCodeAt(index));
    hash = (hash * 0x100000001b3n) & MASK_64;
  }
  return hash.toString(16).padStart(16, "0");
}
