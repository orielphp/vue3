/**
 * The one-shot bookkeeping for the effects channel. An effect is a flash: sent once, delivered on
 * the next response, and acted on exactly once, which the server-assigned id makes checkable.
 *
 * Module-level rather than in the host's `<script setup>`, because a component const is per
 * instance: a host that remounted while the page props still carried the effects would act on them
 * again, and a window event effect would then run the application's listener twice.
 * `lib/notifications` keeps the sibling record the same way.
 */
const seen = new Set<string>();

/**
 * Whether this effect still needs acting on, remembering it if so. Every effect passes through
 * here whichever transport carried it (the shared Inertia prop or the inline bag).
 */
export function shouldConsumeEffect(id: string): boolean {
    if (seen.has(id)) {
        return false;
    }

    seen.add(id);

    return true;
}

/** Test teardown only; never called in the normal render path. */
export function resetEffectBookkeeping(): void {
    seen.clear();
}
