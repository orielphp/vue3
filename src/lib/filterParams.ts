/**
 * A filter field's value as bracket parameters. The table's URL writer and `useOrielSelection`'s
 * query signature both reduce an applied value to something flat, and a rule tree breaks either
 * one done its own way (`[object Object]` in the URL, or every tree collapsing to one signature).
 * Both read this walk, so a new value shape is never new to only one of them.
 */

export type FilterParamValue = string | number | boolean | null | undefined | FilterParamValue[] | { [key: string]: FilterParamValue };

/**
 * Flattens a nested value into bracketed leaf parameters under `prefix`. A list of objects is
 * indexed explicitly (`rules[0][type]`), since a repeated bare `rules[]` cannot say which member a
 * nested key belongs to. A list of scalars is indexed too; PHP reads either as a list. The table's
 * own writer keeps `[]` for a top-level string array.
 *
 * A null or empty-string leaf is dropped: it belongs to a rule the client is not submitting, and a
 * half-rule would make the boundary refuse the whole tree.
 */
export function flattenParams(prefix: string, value: FilterParamValue): Record<string, string> {
    if (value === null || value === undefined) {
        return {};
    }

    if (Array.isArray(value)) {
        return value.reduce<Record<string, string>>(
            (params, member, index) => ({ ...params, ...flattenParams(`${prefix}[${index}]`, member) }),
            {},
        );
    }

    if (typeof value === "object") {
        return Object.entries(value).reduce<Record<string, string>>(
            (params, [key, member]) => ({ ...params, ...flattenParams(`${prefix}[${key}]`, member) }),
            {},
        );
    }

    const scalar = typeof value === "boolean" ? (value ? "1" : "0") : String(value);

    return scalar === "" ? {} : { [prefix]: scalar };
}

/**
 * A value's flattened leaves as ONE deterministic string, for comparing two
 * applied states. Sorted by key so a re-ordered object compares equal, which
 * matters because the same tree can arrive with its keys in either order.
 */
export function flattenSignature(prefix: string, value: FilterParamValue): string {
    return Object.entries(flattenParams(prefix, value))
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .map(([key, member]) => `${key}=${member}`)
        .join("&");
}
