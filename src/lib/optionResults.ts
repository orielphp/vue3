import { isDev } from "@/protocol";

/**
 * The client half of the option-result channel (ADR-0046, extended by ADR-0053 D2).
 * A select mints a token when it opens a create or edit modal, the token rides the
 * request, and the route echoes it in the flashed pair; this module routes each
 * arriving pair to the ONE select still holding that token.
 *
 * It is a plain registry rather than a mounted host, and deliberately so: the
 * payload is field-scoped, so nothing above the field ever needs to see it. The
 * effects host exists because effects are page-global; this is the opposite
 * shape, and giving it a host would have made a field's private result look like
 * page state.
 *
 * TWO MESSAGE TYPES, AND THE KEY DECIDES WHICH. A pair on `createdOptions` means
 * APPEND-and-select; a pair on `updatedOptions` means REPLACE-the-label-in-place.
 * A select registers a handler for each when it opens a modal, so the SERVER's
 * declaration decides what happens rather than which modal the reader opened. That
 * is the difference that makes the two keys load bearing: a route that creates a
 * record when the reader opened an edit modal has genuinely created one, and the
 * field should append it.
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

/** Which instruction an arriving pair carries, named by the share key it rode. */
export type OptionResultKind = "created" | "updated";

export interface OptionResultHandlers {
    created: (pair: CreatedOptionPair) => void;
    updated: (pair: CreatedOptionPair) => void;
}

const handlers = new Map<string, OptionResultHandlers>();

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

    // A token of the same alphabet and length class, since the server guards
    // the shape rather than the source, and the token authorizes nothing (the
    // 2026-08-17 security audit's L2, decided 2026-09-07).
    //
    // This fallback is NOT for happy-dom, which supplies crypto.randomUUID.
    // It is for a SECURE-CONTEXT miss: randomUUID is unavailable over plain
    // HTTP on a non-localhost host, so without this a consumer deploying that
    // way would mint no token at all and every create-option flow would throw.
    return `t-${Math.floor(Math.random() * 1e16).toString(36)}-${Math.floor(Math.random() * 1e16).toString(36)}`;
}

export function registerOptionResult(token: string, handlers_: OptionResultHandlers): void {
    handlers.set(token, handlers_);
}

export function unregisterOptionResult(token: string): void {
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
 * Routes every pair on the shared prop that has not been routed already, with
 * `kind` naming the instruction: the caller passes the key the arrivals rode.
 *
 * An unmatched token is TOLERATED, not thrown: the select that asked may have
 * been unmounted between the submit and the response (a route change mid-create
 * is the real case). It warns in development and drops, extending the ADR-0002
 * tolerance doctrine, and it is marked seen either way so the warning fires once
 * rather than on every subsequent render.
 */
export function consumeOptionResults(arrivals: unknown, kind: OptionResultKind): void {
    if (!Array.isArray(arrivals)) {
        return;
    }

    for (const arrival of arrivals) {
        if (!isPair(arrival)) {
            if (isDev()) {
                console.warn("[oriel] Ignoring a malformed option result (expected {token, value, label}).");
            }

            continue;
        }

        if (seen.has(arrival.token)) {
            continue;
        }

        seen.add(arrival.token);

        const registered = handlers.get(arrival.token);

        if (registered === undefined) {
            if (isDev()) {
                console.warn(
                    `[oriel] An option result arrived for token "${arrival.token}", which no select is waiting on. It was dropped.`,
                );
            }

            continue;
        }

        handlers.delete(arrival.token);
        registered[kind](arrival);
    }
}

/** Test seam: the registry and the seen set are module state, so a suite resets them between cases. */
export function resetOptionResults(): void {
    handlers.clear();
    seen.clear();
}
