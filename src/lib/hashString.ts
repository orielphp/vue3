/**
 * The djb2 hash that derives a stable localStorage key from an identity string, shared by the
 * column manager and the section's persisted collapse. Not a security primitive: a collision only
 * means two surfaces share a preference.
 */
export function hashString(input: string): string {
    let hash = 5381;

    for (let index = 0; index < input.length; index += 1) {
        hash = ((hash << 5) + hash + input.charCodeAt(index)) >>> 0;
    }

    return hash.toString(36);
}
