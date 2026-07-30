import type { ComputedRef } from "vue";
import { computed, inject, watch } from "vue";
import { orielFormKey } from "@/composables/orielForm";
import type { OrielRegistry } from "@/registry";
import type { OrielNode } from "@/protocol";

/**
 * The ADR-0032 T2 mechanism: a container that can conceal part of a form must
 * never let a validation failure hide inside it.
 *
 * A concealing container (a Tabs, a collapsed Section) walks its own wire
 * subtree collecting the field names underneath each concealable region, matches
 * them against the enclosing form's error bag, and reveals the first region
 * carrying an error. Filament v5 solves the same problem with one generic
 * mechanism shared by Tabs, Wizard steps, and collapsible Sections (a DOM walk
 * dispatching an `expand` event off the first `[data-validation-error]`); this
 * is that idea expressed in the renderer's own terms, where the error bag is
 * already reactive data rather than something to be read back out of the DOM.
 *
 * Two properties matter and are unit-tested:
 *
 *   - Dotted child keys count. A compound field's failure arrives keyed
 *     `skills.0` or `metadata.apiKey` (ADR-0027 D2), so matching only exact
 *     field names would miss exactly the errors a compound field aggregates.
 *     The form context's errorsFor() already folds children under their field,
 *     so asking it per collected name is enough.
 *   - Revealing fires on a CHANGE of the erroring set, not on every render.
 *     Re-revealing on each reactive tick would fight a user who deliberately
 *     switched away from the erroring region to look at something else, so a
 *     manual switch after a failed submit is never yanked back; a fresh submit
 *     that changes which regions are failing reveals again.
 */
export interface ConcealableRegion {
    /** Stable identity: a tab's node key, or the section's own storage key. */
    readonly id: string;
    /** The region's wire subtree, walked for field names. */
    readonly nodes: readonly OrielNode[];
}

export interface ConcealedErrors {
    /** The ids of every region currently carrying at least one error. */
    erroring: ComputedRef<readonly string[]>;
    /** Whether a given region carries an error, for per-region marking. */
    hasErrors: (id: string) => boolean;
}

/**
 * Collects every field name in a wire subtree, gated on the registry knowing the
 * node type as a field. Gating on the registry rather than on "has a name prop"
 * keeps a non-field node that happens to carry a name (a table, for instance)
 * out of the match set.
 */
export function collectFieldNames(nodes: readonly OrielNode[], registry: OrielRegistry, into: string[] = []): string[] {
    for (const node of nodes) {
        const name = node.props?.name;

        if (registry.fieldDefault(node.type) !== undefined && typeof name === "string") {
            into.push(name);
        }

        // A create-option form (ADR-0046) rides its select's children but belongs
        // to a different request, so its field names are not this form's and must
        // not join a step's validation scope or an error-reveal match set.
        if (node.props?.createOption === undefined) {
            collectFieldNames(node.children ?? [], registry, into);

            for (const region of Object.values(node.slots ?? {})) {
                collectFieldNames(region, registry, into);
            }
        }
    }

    return into;
}

/**
 * Wires a concealing container to its enclosing form's error bag. Outside a form
 * there is nothing to conceal a failure from, so the composable is inert: no
 * form context means no erroring regions and no reveal.
 *
 * `reveal` is called with the id of the FIRST region carrying an error, in the
 * regions' own declaration order, whenever the erroring set changes to a
 * non-empty one.
 */
export function useConcealedErrors(
    regions: () => readonly ConcealableRegion[],
    registry: () => OrielRegistry,
    reveal: (id: string) => void,
): ConcealedErrors {
    const form = inject(orielFormKey, undefined);

    const erroring = computed<readonly string[]>(() => {
        if (form === undefined) {
            return [];
        }

        return regions()
            .filter((region) => collectFieldNames(region.nodes, registry()).some((name) => form.errorsFor(name).length > 0))
            .map((region) => region.id);
    });

    watch(
        erroring,
        (now, before) => {
            const first = now[0];

            // Only a region that has NEWLY started erroring reveals anything.
            // Retire-on-edit (ADR-0043 amendment 4) makes the erroring set SHRINK
            // as the reader types, and a shrink used to count as a change: fixing
            // the last failure in one tab while another still failed would have
            // yanked the reader into that other tab mid-keystroke. It could not
            // happen before, because an edit left the bag exactly as it was.
            if (first === undefined || !gained(now, before ?? [])) {
                return;
            }

            reveal(first);
        },
        { flush: "post" },
    );

    return {
        erroring,
        hasErrors: (id: string) => erroring.value.includes(id),
    };
}

/** Whether `now` carries a region `before` did not, which is the only reason to reveal. */
function gained(now: readonly string[], before: readonly string[]): boolean {
    return now.some((id) => !before.includes(id));
}
