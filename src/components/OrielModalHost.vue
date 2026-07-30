<script setup lang="ts">
import { router, usePage } from "@inertiajs/vue3";
import { computed, onMounted, watch } from "vue";
import { isDev } from "@/protocol";
import type { OrielNode } from "@/protocol";
import { resolvePrefillUrl, useOrielModals } from "@/composables/orielModals";
import { orielRegionPropPath } from "@/composables/orielPage";
import { inlineEffects } from "@/lib/inlineBag";
import OrielModal from "./OrielModal.vue";

// A flashed client transition (ADR-0018 D1). Effects are one-shot; the host
// owns the open modal stack so a server closeModal reaches the right one.
interface OrielEffect {
    id: string;
    type: string;
    node?: OrielNode;
    target?: string;
    region?: string;
}

interface OrielModalsChrome {
    close?: string;
    loading?: string;
    fetchError?: string;
    fetchRetry?: string;
}

const page = usePage();
const { stack, open, beginClose, beginCloseAll, close } = useOrielModals();

// Effects from a non-navigating request (ADR-0033 D1/D4) arrive inline rather
// than on the shared prop; concatenating keeps the seen-id dedupe and the
// unknown-type tolerance below as the single handling path.
const inline = inlineEffects();

const effects = computed<OrielEffect[]>(() => {
    const shared = page.props.oriel as { effects?: OrielEffect[] } | undefined;

    return [...(shared?.effects ?? []), ...inline.value];
});

// Host chrome strings, resolved server-side per locale (ADR-0018 D7) and shared
// under oriel.modals; the English literals are the tolerance fallback.
const chrome = computed(() => {
    const shared = page.props.oriel as { modals?: OrielModalsChrome } | undefined;
    const modals = shared?.modals ?? {};

    return {
        close: modals.close ?? "Close",
        loading: modals.loading ?? "Loading",
        fetchError: modals.fetchError ?? "This form could not be loaded.",
        fetchRetry: modals.fetchRetry ?? "Try again",
    };
});

/**
 * The ADR-0039 R5 refresh effect: reload one region and nothing else.
 *
 * It lives in this host because the host is where effects are CONSUMED, and
 * keeping one switch is what preserves the seen-id dedupe and the unknown-type
 * tolerance for every effect whatever transport carried it. The naming debt is
 * real and recorded: this component owns the modal stack and now also handles a
 * non-modal effect. Extracting an effects host is worth doing when a third
 * non-modal effect arrives, not for the first.
 *
 * `router.reload` is an ordinary Inertia visit, so it is outside the non-visit
 * seam by construction: no fetch, no client of our own, and the same partial
 * mechanism a table's state change already uses.
 *
 * An unknown region name warns in development and does nothing, deliberately
 * NOT throwing (the server refuses a misspelled placement, and an effect may
 * legitimately outlive the page shape that raised it).
 */
function refreshRegion(region: string | undefined): void {
    if (region === undefined) {
        if (isDev()) {
            console.warn("[oriel] Ignoring a refresh effect that names no region.");
        }

        return;
    }

    const regions = page.props.regions as Record<string, unknown> | undefined;

    if (regions === undefined || !(region in regions)) {
        if (isDev()) {
            console.warn(`[oriel] Ignoring a refresh effect for unknown region "${region}".`);
        }

        return;
    }

    router.reload({ only: [orielRegionPropPath(region)] });
}

// Each effect is processed once, guarded by its server id, the same seen-set
// discipline OrielToaster uses for notifications.
const seen = new Set<string>();

function consume(list: OrielEffect[]): void {
    for (const effect of list) {
        if (seen.has(effect.id)) {
            continue;
        }

        seen.add(effect.id);

        switch (effect.type) {
            case "open-modal":
                // Prefill is opt in (ADR-0018 amendment A2), derived the same
                // way as a clicked modal: a chained modal carries its data
                // inline as field defaults and declares none, so it fetches
                // nothing; a server-opened modal that does declare prefill honors
                // it through the shared resolver.
                if (effect.node !== undefined) {
                    open(effect.node, resolvePrefillUrl(effect.node));
                }

                break;
            case "close-modal":
                beginClose(effect.target);

                break;
            case "close-all-modals":
                beginCloseAll();

                break;
            case "refresh":
                refreshRegion(effect.region);

                break;
            default:
                // ADR-0002 tolerance, extended to effects: warn once in
                // development and ignore an unrecognized type.
                if (isDev()) {
                    console.warn(`[oriel] Ignoring an unknown effect type "${effect.type}".`);
                }
        }
    }
}

// onMounted first, then watch: an effect present at first render (the flash
// then redirect then remount path every Oriel effect takes) is processed once
// the host has mounted, then reactive arrivals are covered by the watch. The
// same flush discipline OrielToaster follows.
onMounted(() => consume(effects.value));
watch(effects, consume);
</script>

<template>
    <OrielModal
        v-for="modal in stack"
        :key="modal.id"
        :node="modal.node"
        :prefill-url="modal.prefillUrl"
        :selection="modal.selection"
        :count="modal.count"
        :completed="modal.completed"
        :submit-extras="modal.submitExtras"
        :chrome="chrome"
        :closing="modal.closing"
        @close="close(modal.id)"
        @close-all="beginCloseAll()"
    />
</template>
