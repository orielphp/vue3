import type { InjectionKey } from "vue";
import type { OrielNode } from "@/protocol";

/**
 * What a component may do with the position the tree draws it at (the ADR-0048
 * amendment of 2026-09-24). A page form uses it to draw the answer to its own
 * scoped re-evaluation in place of the tree's node, and to keep drawing what the
 * reader sees when the tree hands the position a node built from its defaults.
 */
export interface OrielNodeHold {
    /** The node drawn here now, so a component can tell whether this position is its own. */
    drawn(): OrielNode;
    /** Draws this node here in place of the tree's own, or the tree's own again for null. */
    show(node: OrielNode | null): void;
    /**
     * Asked synchronously, before anything draws, each time the tree hands this
     * position a new node: true keeps the node drawn now. Null stops asking.
     */
    keep(decide: ((next: OrielNode, previous: OrielNode) => boolean) | null): void;
}

export const orielNodeHoldKey: InjectionKey<OrielNodeHold> = Symbol("oriel-node-hold");
