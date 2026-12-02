import type { InjectionKey } from "vue";
import type { OrielFormContext } from "@/composables/orielForm";

/** A field, by its name and the form it writes to. */
export interface OrielFieldOwner {
    name: string;
    form: OrielFormContext | undefined;
}

/**
 * Provided by every node renderer: `owner` is the field whose slot holds the node drawn there (a
 * suffix or hint action), as core's state writer reads it, through any action groups between;
 * `slotOwner` is this node itself when it is a field, or a group's own owner, which the renderers
 * of its slots and members read as their owner.
 */
export const orielFieldOwnerKey: InjectionKey<{ owner: () => OrielFieldOwner | undefined; slotOwner: () => OrielFieldOwner | undefined }> = Symbol("orielFieldOwner");
