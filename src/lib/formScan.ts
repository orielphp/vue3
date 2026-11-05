/* Walks over a form's node tree: the reactive name, field triggers, field names and deferred containers. */

import { collectFieldData, type FieldValue } from "@/lib/formSeed";
import type { OrielNode } from "@/protocol";
import type { OrielRegistry } from "@/registry";

/**
 * What a re-evaluation names a form by: its key, else a non-empty action, else
 * the url of its non-navigating save. Never a position.
 */
export function reactiveNameOf(node: OrielNode): string | undefined {
    const wire = (node.props ?? {}) as { action?: unknown; save?: { url?: unknown } };

    if (node.key !== undefined) {
        return node.key;
    }

    if (typeof wire.action === "string" && wire.action !== "") {
        return wire.action;
    }

    return typeof wire.save?.url === "string" ? wire.save.url : undefined;
}

/**
 * Every live field's trigger modifiers, keyed by field name, read off the same
 * walk that collects the defaults. Kept here rather than in each field adapter
 * so the trigger logic is one decision instead of one per field type.
 */
export interface LiveModifiers {
    onBlur: boolean;
    debounce: number | undefined;
}

/** The core accepts `500`, `'500ms'` and `'2s'`. */
function debounceMilliseconds(raw: string): number | undefined {
    const match = /^(\d+)(ms|s)$/.exec(raw);

    if (match === null) {
        return undefined;
    }

    return Number(match[1]) * (match[2] === "s" ? 1000 : 1);
}

function childrenOf(node: OrielNode): OrielNode[] {
    return [...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()];
}

export function collectLiveModifiers(node: OrielNode): Map<string, LiveModifiers> {
    const name = node.props?.name;
    const own: [string, LiveModifiers][] = [];

    if (typeof name === "string" && node.props?.live === true) {
        const raw = node.props.liveDebounce;
        const debounce = typeof raw === "number" ? raw : typeof raw === "string" ? debounceMilliseconds(raw) : undefined;

        own.push([name, {
            onBlur: node.props.liveOnBlur === true,
            debounce: debounce !== undefined && Number.isFinite(debounce) ? debounce : undefined,
        }]);
    }

    if (node.props?.createOption !== undefined) {
        return new Map(own);
    }

    return new Map([...own, ...childrenOf(node).flatMap((child) => [...collectLiveModifiers(child)])]);
}

/**
 * Every field that triggers the non-navigating save, keyed by name, read off
 * the same walk. Deliberately the same shape as collectLiveModifiers above.
 */
export function collectSaveTriggers(node: OrielNode): Map<string, { onBlur: boolean }> {
    const name = node.props?.name;
    const own: [string, { onBlur: boolean }][] = typeof name === "string" && node.props?.savesOnChange === true
        ? [[name, { onBlur: node.props.savesOnBlur === true }]]
        : [];

    // A create-option modal is a form of its own, so its fields never trigger
    // this form's save.
    if (node.props?.createOption !== undefined) {
        return new Map(own);
    }

    return new Map([...own, ...childrenOf(node).flatMap((child) => [...collectSaveTriggers(child)])]);
}

/** Every field name a schema renders, for the two reactive contracts in the form. */
export function collectFieldNames(node: OrielNode, registry: OrielRegistry): Set<string> {
    const names: Record<string, FieldValue> = {};
    collectFieldData(node, registry, names);

    return new Set(Object.keys(names));
}

/**
 * The keys of every withheld container inside a form, read off the node,
 * which names each one whether or not its placeholder has entered the
 * viewport. An option modal is a form of its own and keeps its own.
 */
export function collectWithheldKeys(node: OrielNode): Set<string> {
    // A table is asked for by its id, the key its own follow-up names.
    const key = node.type === "table" && typeof node.props?.id === "string" ? node.props.id : node.key;
    const own = node.props?.withheld !== undefined && key !== undefined ? [key] : [];

    if (node.props?.createOption !== undefined || node.props?.editOption !== undefined) {
        return new Set(own);
    }

    return new Set([...own, ...childrenOf(node).flatMap((child) => [...collectWithheldKeys(child)])]);
}

/**
 * The field names under each keyed node that arrived loaded. Nodes sharing a
 * key are merged, and a key withheld anywhere in this tree is left out, so it
 * keeps what it last held.
 */
export function arrivedContainers(root: OrielNode, registry: OrielRegistry): Map<string, string[]> {
    const withheld = new Set<string>();
    const found = new Map<string, Set<string>>();

    const walk = (node: OrielNode): void => {
        if (node.key !== undefined) {
            if (node.props?.withheld !== undefined) {
                withheld.add(node.key);
            } else {
                found.set(node.key, new Set([...(found.get(node.key) ?? []), ...collectFieldNames(node, registry)]));
            }
        }

        if (node.props?.createOption !== undefined || node.props?.editOption !== undefined) {
            return;
        }

        for (const child of childrenOf(node)) {
            walk(child);
        }
    };

    walk(root);

    return new Map([...found].filter(([key]) => !withheld.has(key)).map(([key, names]) => [key, [...names]]));
}
