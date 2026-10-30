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

function declaresBigIntegers(page: string | null | undefined): boolean {
    try {
        return (JSON.parse(page ?? "") as { preserveBigIntegers?: unknown } | null)?.preserveBigIntegers === true;
    } catch {
        return false;
    }
}

const declared = new WeakMap<Element, boolean>();

/**
 * Whether the host runs Inertia with `preserve_big_integers`, which it declares on the page object
 * and Inertia's Vue adapter does not expose. With it off Inertia's serializer throws on a BigInt,
 * so state must not hold one. Read from the initial page and kept per element, the option being
 * application config rather than something that varies by response.
 */
function preservesBigIntegers(): boolean {
    const element = typeof document === "undefined" ? null : document.querySelector("[data-page]");

    if (element === null) {
        return false;
    }

    const known = declared.get(element);

    if (known !== undefined) {
        return known;
    }

    const preserves = declaresBigIntegers(element.tagName === "SCRIPT" ? element.textContent : (element as HTMLElement).dataset.page);

    declared.set(element, preserves);

    return preserves;
}

/**
 * With the host's option on, an integer JSON.parse would round comes back as the exact
 * BigInt, as Inertia revives a page prop.
 */
export function parseJson(text: string): unknown {
    if (! preservesBigIntegers()) {
        return JSON.parse(text);
    }

    return JSON.parse(text, (_key, item: unknown, context?: { source?: string }) =>
        typeof item === "number" && !Number.isSafeInteger(item) && /^-?\d+$/.test(context?.source ?? "")
            ? BigInt(context!.source!)
            : item,
    );
}
