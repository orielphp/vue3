import { usePage } from "@inertiajs/vue3";
import { orielShared } from "@/lib/orielShared";
import { onBeforeUnmount, watch } from "vue";
import {
    consumeOptionResults,
    type CreatedOptionPair,
    mintCreatedOptionToken,
    registerOptionResult,
    unregisterOptionResult,
} from "@/lib/optionResults";

export interface CreatedOptionChannel {
    /** Mints a token, registers both handlers for it, and makes it the one this field waits on. */
    arm: () => string;
    /** Unregisters the token this field waits on, if any. */
    release: () => void;
}

/**
 * The created- and updated-option channel a select and an editable cell share. A field waits on
 * one token at a time: a second open replaces the first, the token is released on unmount so a
 * pair can never be written into a field that has gone, and a pair that arrives clears it before
 * its handler runs. The two watches read the page's flashed pairs; the key a pair arrives on is
 * the instruction, so `createdOptions` runs the append handler and `updatedOptions` the replace
 * one. Called where the field's watches stood, since both are immediate.
 */
export function useOrielCreatedOptionChannel(handlers: {
    created: (pair: CreatedOptionPair) => void;
    updated: (pair: CreatedOptionPair) => void;
    onRelease?: () => void;
}): CreatedOptionChannel {
    // Read defensively: a field mounted outside an Inertia page (every unit test) has no page object.
    const page = usePage() as { props?: Record<string, unknown> } | undefined;

    let pendingToken: string | undefined;

    function arm(): string {
        const token = mintCreatedOptionToken();

        pendingToken = token;
        registerOptionResult(token, {
            created: (pair) => {
                pendingToken = undefined;
                handlers.created(pair);
            },
            updated: (pair) => {
                pendingToken = undefined;
                handlers.updated(pair);
            },
        });

        return token;
    }

    function release(): void {
        if (pendingToken !== undefined) {
            unregisterOptionResult(pendingToken);
            pendingToken = undefined;
        }

        handlers.onRelease?.();
    }

    watch(
        () => orielShared(page)?.createdOptions,
        (arrivals) => consumeOptionResults(arrivals, "created"),
        { immediate: true },
    );

    watch(
        () => orielShared(page)?.updatedOptions,
        (arrivals) => consumeOptionResults(arrivals, "updated"),
        { immediate: true },
    );

    onBeforeUnmount(release);

    return { arm, release };
}
