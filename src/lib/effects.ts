/**
 * The one-shot bookkeeping for the ADR-0018 effects channel.
 *
 * An effect is a FLASH: the server sends it once, it is delivered on exactly the
 * next response, and the client must act on it exactly once. The id the server
 * assigns is what makes that checkable, and this is where the record of which
 * ids have been acted on lives.
 *
 * It lives in a module rather than in the host's `<script setup>`, which is where
 * it used to sit, and the difference is not cosmetic. A `<script setup>` const is
 * per component INSTANCE, so the guarantee it provided was "once per host
 * lifetime" rather than "once", and a host that unmounted and remounted while the
 * page props still carried the effects would act on all of them again. That was
 * invisible while every effect was idempotent by nature: opening an already-open
 * modal, or marking an already-closing one, changes nothing the second time.
 * ADR-0065's window event is the first effect where it is NOT, because firing it
 * twice makes the host application's own listener run twice, and a listener that
 * increments something is then simply wrong. The pin that asserts single delivery
 * is what surfaced this.
 *
 * `lib/notifications` keeps the sibling record for the same reason and in the
 * same shape.
 */
const seen = new Set<string>();

/**
 * Whether this effect still needs acting on, remembering it if so. Every effect
 * passes through here, whichever transport carried it (the shared Inertia prop or
 * the ADR-0033 D4 inline bag), so the guarantee does not depend on delivery path.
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
