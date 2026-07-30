import { isDev } from "@/protocol";

/**
 * The client half of the created-option channel (ADR-0046). A select mints a
 * token when it opens its create modal, the token rides the create request, and
 * the route echoes it in the flashed pair; this module routes each arriving pair
 * to the ONE select still holding that token.
 *
 * It is a plain registry rather than a mounted host, and deliberately so: the
 * payload is field-scoped, so nothing above the field ever needs to see it. The
 * effects host exists because effects are page-global; this is the opposite
 * shape, and giving it a host would have made a field's private result look like
 * page state.
 */
/**
 * The request field the token rides. Underscore prefixed like Laravel's own
 * `_token` and `_method`, so it reads as plumbing and a FormRequest's
 * validated() never returns it.
 */
export const CREATED_OPTION_TOKEN_KEY = "_oriel_option_token";

export interface CreatedOptionPair {
    token: string;
    value: string | number;
    label: string;
}

const handlers = new Map<string, (pair: CreatedOptionPair) => void>();

// Tokens already routed (or already refused). Module-level, so the arrival is
// processed exactly once no matter how many selects are watching the shared
// prop, and a repeated flash of the same token is a no-op rather than a second
// append. This is the same exactly-once discipline the effects host runs on
// effect ids, kept here because the payload has no host.
const seen = new Set<string>();

/** A token the server's guard will accept: A-Z, a-z, 0-9, hyphen, underscore, 8 to 64 characters. */
export function mintCreatedOptionToken(): string {
    const uuid = globalThis.crypto?.randomUUID?.();

    if (typeof uuid === "string") {
        return uuid;
    }

    // happy-dom and older browsers: a token of the same alphabet and length
    // class, since the server guards the shape rather than the source.
    return `t-${Math.floor(Math.random() * 1e16).toString(36)}-${Math.floor(Math.random() * 1e16).toString(36)}`;
}

export function registerCreatedOption(token: string, handler: (pair: CreatedOptionPair) => void): void {
    handlers.set(token, handler);
}

export function unregisterCreatedOption(token: string): void {
    handlers.delete(token);
}

function isPair(value: unknown): value is CreatedOptionPair {
    if (typeof value !== "object" || value === null) {
        return false;
    }

    const pair = value as { token?: unknown; value?: unknown; label?: unknown };

    return (
        typeof pair.token === "string"
        && (typeof pair.value === "string" || typeof pair.value === "number")
        && typeof pair.label === "string"
    );
}

/**
 * Routes every pair on the shared prop that has not been routed already.
 *
 * An unmatched token is TOLERATED, not thrown: the select that asked may have
 * been unmounted between the submit and the response (a route change mid-create
 * is the real case). It warns in development and drops, extending the ADR-0002
 * tolerance doctrine, and it is marked seen either way so the warning fires once
 * rather than on every subsequent render.
 */
export function consumeCreatedOptions(arrivals: unknown): void {
    if (!Array.isArray(arrivals)) {
        return;
    }

    for (const arrival of arrivals) {
        if (!isPair(arrival)) {
            if (isDev()) {
                console.warn("[oriel] Ignoring a malformed created option (expected {token, value, label}).");
            }

            continue;
        }

        if (seen.has(arrival.token)) {
            continue;
        }

        seen.add(arrival.token);

        const handler = handlers.get(arrival.token);

        if (handler === undefined) {
            if (isDev()) {
                console.warn(
                    `[oriel] A created option arrived for token "${arrival.token}", which no select is waiting on. It was dropped.`,
                );
            }

            continue;
        }

        handlers.delete(arrival.token);
        handler(arrival);
    }
}

/** Test seam: the registry and the seen set are module state, so a suite resets them between cases. */
export function resetCreatedOptions(): void {
    handlers.clear();
    seen.clear();
}
