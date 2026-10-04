import type { ComputedRef, InjectionKey } from "vue";

/**
 * What a fused group tells the fields it holds: they draw frameless, naming themselves with a
 * visually hidden label, and point `aria-describedby` at the group's one error message.
 */
export interface OrielFusedContext {
    describedBy: ComputedRef<string | undefined>;
    /** The one message the group shows, so only the member that produced it points at it. */
    shownMessage: ComputedRef<string | undefined>;
}

export const orielFusedKey: InjectionKey<OrielFusedContext> = Symbol("oriel-fused-group");
