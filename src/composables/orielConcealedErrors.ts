import type { ComputedRef } from "vue";
import { computed, inject, watch } from "vue";
import { orielFormKey } from "@/composables/orielForm";
import { formChildren, ownedStateSlots } from "@/lib/formSeed";
import type { OrielRegistry } from "@/registry";
import type { OrielNode } from "@/protocol";

/**
 * A container that can conceal part of a form must never let a validation failure hide inside it.
 *
 * A concealing container (Tabs, a collapsed Section) walks its own subtree collecting the field
 * names under each concealable region, matches them against the form's error bag, and reveals the
 * first region carrying an error. v5 shares one mechanism across Tabs, Wizard steps and
 * collapsible Sections (a DOM walk dispatching `expand` from the first `[data-validation-error]`);
 * here the error bag is already reactive data.
 *
 * Two properties are unit-tested. Dotted child keys count: a compound field's failure arrives
 * keyed `skills.0` or `metadata.apiKey`, and errorsFor() folds children under their field, so
 * asking it per collected name is enough. And revealing fires on a change of the erroring set, not
 * every render, so a reader who switched away from the erroring region is never yanked back; a
 * fresh submit that changes which regions fail reveals again.
 */
export interface ConcealableRegion {
    /** Stable identity: a tab's node key, or the section's storage key. */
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
 * Collects every field name in a subtree, gated on the registry knowing the node type as a field,
 * so a non-field node carrying a name (a table) stays out of the match set.
 */
export function collectFieldNames(nodes: readonly OrielNode[], registry: OrielRegistry, into: string[] = []): string[] {
    for (const node of nodes) {
        const name = node.props?.name;

        if (registry.fieldDefault(node.type) !== undefined && typeof name === "string") {
            into.push(name);
        }

        // A modal's form rides its select's or action's subtree but belongs to another request, so
        // formChildren never enters it: its names join neither a step's validation scope nor an
        // error-reveal match.
        collectFieldNames(formChildren(node), registry, into);
    }

    return into;
}

/**
 * Collects the field names an enclosing form can draw a message on, a different question from
 * collectFieldNames() above. This walk stops at a field rather than descending: a field's name
 * already covers every key beneath it, since the form context folds dotted child keys under their
 * field, so `lines` answers for `lines.4.hours`.
 *
 * A repeater's rows and template carry qualified names (`items.0.title`, `items.*.title`), so
 * descending there could not mask a top-level key. A Select's create-option schema, though, rides
 * a `create-option` slot with bare names (a `name` field under a select `team_id`); those belong
 * to another request, and collecting them would let this form report a top-level `name` failure as
 * drawable when nothing draws it, so the walk never enters that slot. A field's other slots
 * (an error message slot) hold form state and are walked.
 */
export function collectPlaceableNames(
    nodes: readonly OrielNode[],
    registry: OrielRegistry,
    into: string[] = [],
): string[] {
    for (const node of nodes) {
        const name = node.props?.name;
        const isField = registry.fieldDefault(node.type) !== undefined;

        if (isField && typeof name === "string") {
            into.push(name);

            // The field's name answers for what its children hold, but a field in one of its slots
            // is a field of its own (v5 reads it as form state). A repeater or builder owns its
            // template and item actions, whose qualified names its own key already answers for.
            collectPlaceableNames(
                registry.ownsSubtreeState(node.type) ? ownedStateSlots(node) : formChildren({ ...node, children: [] }),
                registry,
                into,
            );

            continue;
        }

        // A nested form is its own error surface with its own notice, so its fields are not this
        // form's to draw on.
        if (node.type !== "form") {
            collectPlaceableNames(formChildren(node), registry, into);
        }
    }

    return into;
}

/**
 * Whether `key` is one the field `name` answers for: its own key or a dotted descendant
 * errorKeysFor() folds under it. The form context's fold, spelled once so the notice and the bag
 * agree on what drawable means.
 */
export function answersFor(name: string, key: string): boolean {
    return key === name || key.startsWith(`${name}.`);
}

/**
 * Wires a concealing container to its enclosing form's error bag; outside a form the composable is
 * inert. `reveal` is called with the first erroring region's id, in declaration order, whenever
 * the erroring set changes to a non-empty one.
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

            // Only a region that newly started erroring reveals anything. Retiring a verdict on
            // edit makes the erroring set shrink as the reader types, and fixing one tab's failure
            // must not yank the reader into another tab that still fails.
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

/** Whether `now` carries a region `before` did not, the only reason to reveal. */
function gained(now: readonly string[], before: readonly string[]): boolean {
    return now.some((id) => !before.includes(id));
}
