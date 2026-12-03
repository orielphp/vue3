import type { OrielNode } from "@/protocol";
import type { OrielRegistry } from "@/registry";
import { deepCloneRow } from "@/lib/itemFields";

/**
 * A form's first-paint values, shared by the form and by a trigger that must post them before
 * the form exists. The subtree is walked because fields may sit inside layout containers rather
 * than being direct children, and each field type's initial value comes from a registry
 * resolver ("" text, false checkbox, [] tags/checkbox-list, {} key-value), including a
 * host-registered custom field's own resolver.
 */
export type FieldValue = string | number | boolean | Array<string | number | boolean> | Record<string, string>;

/**
 * Where a form's own fields end: a select's option modals and an action's modal post to their
 * own routes, so nothing beneath them is this form's (core's seed, validation and reactive walks
 * stop at the same nodes).
 */
export function endsFormScope(node: OrielNode): boolean {
    return node.type === "action" || node.props?.createOption !== undefined || node.props?.editOption !== undefined;
}

/**
 * What a walk over a form's nodes enters beneath `node`: its children and every slot, a field's
 * own slots included (a field in another field's slot is form state, as in v5). Not an action's
 * modal, nor the option modals a select's create-option and edit-option slots draw.
 */
export function formChildren(node: OrielNode): OrielNode[] {
    if (node.type === "action") {
        return [];
    }

    const { "create-option": _create, "edit-option": _edit, ...slots } = node.slots ?? {};

    return [...(node.children ?? []), ...Object.values(slots).flat()];
}

export function collectFieldData(node: OrielNode, registry: OrielRegistry, into: Record<string, FieldValue>): void {
    const resolveDefault = registry.fieldDefault(node.type);
    const name = node.props?.name;

    if (resolveDefault && typeof name === "string") {
        // useForm's live state is a shallow spread of this object; an uncloned
        // compound default would make the field's MODEL the wire node's own object.
        into[name] = deepCloneRow(resolveDefault(node, registry)) as FieldValue;
    }

    // A repeater owns every value beneath it: its own key holds the whole ordered
    // array, and its items/template carry names like `items.0.title` /
    // `items.*.title` that must not be collected as flat keys alongside it.
    // A modal's fields belong to a different form (they submit to their own route), so formChildren
    // never enters them.
    if (registry.ownsSubtreeState(node.type)) {
        return;
    }

    for (const child of formChildren(node)) {
        collectFieldData(child, registry, into);
    }
}
