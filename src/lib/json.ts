/**
 * JSON for state that may hold a BigInt, which Inertia makes of an integer past 2^53 when the host
 * turns on `preserve_big_integers`. Plain JSON.stringify throws on a BigInt and JSON.parse rounds
 * such an integer, so a record key past 2^53 either kills the call or names another record.
 */

const rawJSON = (JSON as { rawJSON?: (text: string) => unknown }).rawJSON;

/**
 * A BigInt goes out as a JSON number, so PHP decodes the int it sent. Where the browser lacks
 * JSON.rawJSON (Baseline 2025) it goes out as a digit string, which is what Inertia's own visits
 * send.
 */
export function stringifyJson(value: unknown): string {
    return JSON.stringify(value, (_key, item: unknown) =>
        typeof item === "bigint" ? (rawJSON?.(item.toString()) ?? item.toString()) : item,
    );
}

/** An integer JSON.parse would round comes back as the exact BigInt, as Inertia revives a page prop. */
export function parseJson(text: string): unknown {
    return JSON.parse(text, (_key, item: unknown, context?: { source?: string }) =>
        typeof item === "number" && !Number.isSafeInteger(item) && /^-?\d+$/.test(context?.source ?? "")
            ? BigInt(context!.source!)
            : item,
    );
}
