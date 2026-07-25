/**
 * The djb2 hash used to derive a stable localStorage key from an identity
 * string. Extracted from the column manager (ADR-0025 D4) when the section's
 * persisted collapse (ADR-0032 P1) needed the same derivation, so the two
 * persistence surfaces share one implementation rather than drifting.
 *
 * Not a security primitive: it exists to keep a key short and path-scoped, and a
 * collision merely means two sections would share a preference.
 */
export function hashString(input: string): string {
    let hash = 5381;

    for (let index = 0; index < input.length; index += 1) {
        hash = ((hash << 5) + hash + input.charCodeAt(index)) >>> 0;
    }

    return hash.toString(36);
}
