import type { Ref } from "vue";
import { getCurrentInstance, inject, onBeforeUnmount } from "vue";
import { router } from "@inertiajs/vue3";

import { collectFieldData, type FieldValue } from "@/lib/formSeed";
import { ACTION_SCOPE_PROP, isDev, REACTIVE_ACTION, REACTIVE_KEY, REACTIVE_MOUNTING, REACTIVE_OPENING, REACTIVE_OUTER_RECORD, REACTIVE_OUTER_RECORDS, REACTIVE_PARENTS, REACTIVE_RECORD, REACTIVE_REGION } from "@/protocol";
import type { OrielNode } from "@/protocol";
import { defaultRegistry, registryKey } from "@/registry";
import { orielRegionNameKey } from "./orielPage";
import { keyedLinks, orielParentKey, PARENTS_KEY, parentPayload, routeParentErrors } from "./orielParents";

export type OrielMount = (node: OrielNode, processing: Ref<boolean>, open: (answer: OrielNode) => void) => void;

/**
 * A nested action declaring `mountUsing()` opens only on its mount pass's answer, as v5 opens
 * a modal only once its mount returns. The click posts what the modal form will seed, before
 * the form exists, with the chain; the page answers the modal to open, or the errors that
 * decline it, painted on the parents. Called in the opener's setup, where its chain and region
 * are provided.
 */
export function useOrielMount(): OrielMount {
    const parent = inject(orielParentKey, undefined);
    // The host that draws the modal sits outside every region, so a nested opener keeps its
    // parent's, as useOrielModals() does.
    const region = inject(orielRegionNameKey, undefined) ?? parent?.region;
    const registry = inject(registryKey, undefined)?.value ?? defaultRegistry();
    // An answer landing after the trigger went, or after a modal around it began closing, belongs
    // to nothing: opening it would draw a nested modal over a parent the reader dismissed.
    let disposed = false;

    if (getCurrentInstance()) {
        onBeforeUnmount(() => {
            disposed = true;
        });
    }

    const chainOpen = (): boolean => {
        for (let link = parent; link !== undefined; link = link.parent) {
            if (!link.isOpen()) {
                return false;
            }
        }

        return true;
    };

    return (node, processing, open) => {
        const url = node.props?.reactive;

        if (typeof url !== "string" || node.key === undefined) {
            if (isDev()) {
                console.warn(`[oriel] Ignoring a click on "${String(node.props?.label)}", which opens after a mount pass and names no endpoint to send it to.`);
            }

            return;
        }

        const seed: Record<string, FieldValue> = {};

        collectFieldData({ type: "form", children: node.children ?? [] }, registry, seed);

        const links = keyedLinks(parent);
        const record = node.props?.record;
        const outerRecord = node.props?.outerRecord;
        const outerRecords = node.props?.outerRecords;
        let answer: OrielNode | null = null;

        const body = {
            [REACTIVE_KEY]: {
                state: nestDotted(seed),
                updated: null,
                [REACTIVE_ACTION]: typeof node.props?.reactiveKey === "string" ? node.props.reactiveKey : node.key,
                ...(region === undefined ? {} : { [REACTIVE_REGION]: region }),
                ...(typeof record === "string" ? { [REACTIVE_RECORD]: record } : {}),
                ...(typeof outerRecord === "string" ? { [REACTIVE_OUTER_RECORD]: outerRecord } : {}),
                ...(Array.isArray(outerRecords) && outerRecords.length > 0 ? { [REACTIVE_OUTER_RECORDS]: outerRecords } : {}),
                ...(links.length > 0 ? { [REACTIVE_PARENTS]: parentPayload(links) } : {}),
                // Nothing is typed yet, so every field still holds its seed.
                [REACTIVE_OPENING]: Object.keys(seed),
                [REACTIVE_MOUNTING]: true,
            },
        } as unknown as Parameters<typeof router.post>[1];

        router.post(url + window.location.search, body, {
            only: [ACTION_SCOPE_PROP],
            preserveState: true,
            preserveScroll: true,
            preserveErrors: true,
            preserveUrl: true,
            onStart: () => {
                processing.value = true;
            },
            // Read as the page updates, as a modal's own answer is: errors an earlier visit left
            // route the visit to onError.
            onBeforeUpdate: (page) => {
                const scope = (page?.props as Record<string, unknown> | undefined)?.[ACTION_SCOPE_PROP];

                answer = typeof scope === "object" && scope !== null ? (scope as OrielNode) : null;
            },
            onFinish: () => {
                processing.value = false;

                if (disposed || !chainOpen() || answer === null || answer.key !== node.key) {
                    return;
                }

                const errors = answer.props?.mountErrors;

                if (typeof errors === "object" && errors !== null) {
                    decline(errors as Record<string, string>);

                    return;
                }

                // v5 resets the error bag once a mount returns: the parents' earlier errors are
                // no longer the verdict.
                for (const link of links) {
                    link.clearErrors();
                }

                open(answer);
            },
        });

        function decline(errors: Record<string, string>): void {
            const routed = routeParentErrors(errors, links);
            const unpainted = Object.keys(errors).filter((key) => key !== PARENTS_KEY && !routed.includes(key));

            if (unpainted.length > 0 && isDev()) {
                console.warn(`[oriel] "${node.key}" declined to open with errors naming no parent field: ${unpainted.join(", ")}.`);
            }
        }
    };
}

/** A form's flat seed as its body posts it: `team.name` nests, as useForm's data() nests it. */
function nestDotted(flat: Record<string, unknown>): Record<string, unknown> {
    const nested: Record<string, unknown> = {};

    for (const [name, value] of Object.entries(flat)) {
        const segments = name.split(".");
        let target = nested;

        for (const segment of segments.slice(0, -1)) {
            const next = target[segment];

            target = (target[segment] = typeof next === "object" && next !== null ? next : {}) as Record<string, unknown>;
        }

        target[segments[segments.length - 1] as string] = value;
    }

    return nested;
}
