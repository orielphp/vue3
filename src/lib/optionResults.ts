import { isDev } from "@/protocol";

/**
 * The client half of the option-result channel. A select mints a token when it opens a create or
 * edit modal, the token rides the request, and the route echoes it in the flashed pair; this
 * module routes each arriving pair to the one select holding that token. A plain registry rather
 * than a mounted host, because the payload is field-scoped and nothing above the field needs it.
 *
 * The share key decides the instruction: a pair on `createdOptions` means append and select, one
 * on `updatedOptions` means replace the label in place. The server's declaration decides, not
 * which modal the reader opened, so a route that creates a record from an edit modal gets an
 * append.
 */
/**
 * The request field the token rides. Underscore prefixed like Laravel's own
 * `_token` and `_method`, so it reads as plumbing and a FormRequest's
 * validated() never returns it.
 */
export const CREATED_OPTION_TOKEN_KEY = "_oriel_option_token";

export interface CreatedOptionPair {
    token: string;
    value: string | number | bigint;
    label: string;
}

/** Which instruction an arriving pair carries, named by the share key it rode. */
export type OptionResultKind = "created" | "updated";

export interface OptionResultHandlers {
    created: (pair: CreatedOptionPair) => void;
    updated: (pair: CreatedOptionPair) => void;
}

const handlers = new Map<string, OptionResultHandlers>();

// Tokens already routed or refused. Module-level, so an arrival is processed once however many
// selects watch the shared prop, and a repeated flash is a no-op.
const seen = new Set<string>();

/**
 * A token the server's guard will accept: A-Z, a-z, 0-9, hyphen, underscore, 8 to 64
 * characters.
 */
export function mintCreatedOptionToken(): string {
    const uuid = globalThis.crypto?.randomUUID?.();

    if (typeof uuid === "string") {
        return uuid;
    }

    // A token of the same alphabet and length class: the server guards the shape, not the source,
    // and the token authorizes nothing. This covers a non-secure context (plain HTTP on a
    // non-localhost host), where randomUUID is unavailable and every create-option flow would
    // otherwise throw.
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
        && (typeof pair.value === "string" || typeof pair.value === "number" || typeof pair.value === "bigint")
        && typeof pair.label === "string"
    );
}

/**
 * Routes every pair on the shared prop not yet routed, with `kind` naming the instruction by the
 * key the arrivals rode. An unmatched token is tolerated: the asking select may have unmounted
 * mid-create. It warns in development and drops, and is marked seen so the warning fires once.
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

/**
 * Test seam: the registry and the seen set are module state, so a suite resets them between
 * cases.
 */
export function resetOptionResults(): void {
    handlers.clear();
    seen.clear();
}
