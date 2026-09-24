<script setup lang="ts">
import { router, usePage } from "@inertiajs/vue3";
import { computed, onMounted, watch } from "vue";
import { isDev } from "@/protocol";
import type { OrielNode } from "@/protocol";
import { resolvePrefillUrl, useOrielModals } from "@/composables/orielModals";
import { activeOrielDeferredRegistry, orielLoadedHeaders } from "@/composables/orielDeferred";
import { orielRegionPropPath } from "@/composables/orielPage";
import { shouldConsumeEffect } from "@/lib/effects";
import { inlineEffects } from "@/lib/inlineBag";
import { closeNotification } from "@/lib/notifications";
import OrielModal from "./OrielModal.vue";

// A flashed client transition (ADR-0018 D1). Effects are one-shot; the host
// owns the open modal stack so a server closeModal reaches the right one.
interface OrielEffect {
    id: string;
    type: string;
    node?: OrielNode;
    target?: string;
    region?: string;
    // ADR-0065 D2: the window event's name and its optional payload. `payload` is
    // absent rather than empty when the event carries no data, per canonical form.
    name?: string;
    payload?: Record<string, unknown>;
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
 * tolerance for every effect whatever transport carried it.
 *
 * THE THIRD NON-MODAL EFFECT HAS NOW ARRIVED, which is the threshold this note
 * used to set for extracting a separate effects host, and the extraction is
 * REFUSED on inspection rather than deferred again (ADR-0065). A second host
 * would mount beside this one and read the same effects list, so it would need
 * its own seen set, and two seen sets over one list is how every effect comes to
 * be consumed twice: the modal host would fire the event effects it does not
 * handle straight past its `default` branch while the effects host fired them
 * too. Consumption has to happen exactly once, which means exactly one consumer.
 *
 * So the debt is paid by naming rather than by splitting. This component is the
 * effects host that also owns the modal stack; the stack is what could be
 * extracted, not the switch.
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

    router.reload({
        only: [orielRegionPropPath(region)],
        ...orielLoadedHeaders(activeOrielDeferredRegistry()),
    });
}

/**
 * The ADR-0065 D2 window event: fire a DOM CustomEvent so the host application's
 * own JavaScript learns that something happened.
 *
 * This is the one effect whose whole job is to leave Oriel. Nothing here
 * interprets the name or the payload, and nothing executes: `detail` is data
 * handed to listeners the HOST registered, so what reaches them is whatever the
 * server said and what they do with it is theirs. The name was already checked
 * server-side for a shape that cannot shadow a native DOM event.
 *
 * `bubbles` is left at its default of false. The event is dispatched ON window,
 * which is where a `.window`-style listener already sits, and bubbling from the
 * top of the tree reaches nothing further anyway.
 *
 * An effect carrying no name is ignored with a development warning, the same
 * tolerance `refresh` gives a nameless region: an effect is one-shot and may
 * legitimately outlive the page shape that raised it.
 */
function fireEvent(name: string | undefined, payload: Record<string, unknown> | undefined): void {
    if (name === undefined || name === "") {
        if (isDev()) {
            console.warn("[oriel] Ignoring an event effect that names no event.");
        }

        return;
    }

    window.dispatchEvent(new CustomEvent(name, { detail: payload ?? {} }));
}

// Each effect is acted on once, guarded by its server id. The record lives in
// `lib/effects` rather than here, so the guarantee is "once" rather than "once
// per host lifetime"; see that module for why the distinction started mattering.
function consume(list: OrielEffect[]): void {
    for (const effect of list) {
        if (! shouldConsumeEffect(effect.id)) {
            continue;
        }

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
            case "event":
                fireEvent(effect.name, effect.payload);

                break;
            case "close-notification":
                // Silent on an id that is not on screen (ADR-0065 D3): a toast
                // that dismissed itself before the handler ran is the ordinary
                // case, not an author error, so unlike an unknown region this
                // warns about nothing.
                if (effect.target !== undefined) {
                    closeNotification(effect.target);
                }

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
        :region="modal.region"
        :chrome="chrome"
        :closing="modal.closing"
        @close="close(modal.id)"
        @close-all="beginCloseAll()"
    />
</template>
