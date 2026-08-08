/**
 * A filter field's value as bracket parameters (ADR-0051 D1/D4a, extended by
 * ADR-0054 D4a for the rule tree).
 *
 * ONE WALK, TWO READERS. The table's URL writer and `useOrielSelection`'s query
 * signature both need to reduce a filter's applied value to something flat, and
 * before ADR-0054 each did it its own way: the writer handled a scalar or a
 * list of scalars, and the signature interpolated the value into a template
 * literal. A rule tree breaks both. The writer would have written `[object
 * Object]` into the URL, and the signature would have collapsed EVERY tree to
 * the identical string, which is the precise defect ADR-0051 already shipped
 * once and had to fix in `querySignature` (a filter's value became an object
 * and every filter stringified alike, with the type checker satisfied and no
 * test asserting it). Both now read this walk, so a value shape that is new to
 * one is never new to only one.
 */

export type FilterParamValue = string | number | boolean | null | undefined | FilterParamValue[] | { [key: string]: FilterParamValue };

/**
 * Flattens a nested value into bracketed leaf parameters under `prefix`.
 *
 * A list of OBJECTS is indexed explicitly (`rules[0][type]`) because a
 * repeated bare `rules[]` cannot express which member a nested key belongs to.
 * A list of SCALARS is indexed too rather than repeated as `values[]`: PHP
 * reads a contiguous integer-keyed array as a list either way, and one rule
 * beats two. The caller that predates this walk keeps its own `[]` spelling for
 * a top-level string array, so no existing filter's URL changes shape.
 *
 * A null or empty-string leaf is DROPPED rather than written as an empty
 * parameter: an empty setting belongs to a rule the client is not submitting at
 * all (ADR-0054 D4b), so writing one would put a half-rule on the wire that the
 * boundary would then refuse the whole tree for.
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
