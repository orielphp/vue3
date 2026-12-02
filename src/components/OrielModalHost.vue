<script setup lang="ts">
import { router, usePage } from "@inertiajs/vue3";
import { computed, onMounted, watch } from "vue";
import { isDev } from "@/protocol";
import type { OrielNode } from "@/protocol";
import { resolvePrefillUrl, useOrielModals } from "@/composables/orielModals";
import { fillOpenModal } from "@/composables/orielParents";
import { activeOrielDeferredRegistry, orielBackgroundHeaders, orielFollowUp } from "@/composables/orielDeferred";
import { orielRegionPropPath } from "@/composables/orielPage";
import { shouldConsumeEffect } from "@/lib/effects";
import { inlineEffects } from "@/lib/inlineBag";
import { closeNotification } from "@/lib/notifications";
import OrielModal from "./OrielModal.vue";

// A flashed client transition. Effects are one-shot; the host owns the modal stack so a server
// closeModal reaches the right one.
interface OrielEffect {
    id: string;
    type: string;
    node?: OrielNode;
    target?: string;
    region?: string;
    // The window event's name and optional payload; `payload` is absent rather than empty when
    // there is no data.
    name?: string;
    payload?: Record<string, unknown>;
    // The fill-modal effect's values, by field name.
    values?: Record<string, unknown>;
}

interface OrielModalsChrome {
    close?: string;
    loading?: string;
    fetchError?: string;
    fetchRetry?: string;
    cancel?: string;
}

const page = usePage();
const { stack, open, beginClose, beginCloseAll, close, closeAll } = useOrielModals();

// Effects from a non-navigating request arrive inline rather than on the shared prop;
// concatenating keeps the seen-id dedupe and unknown-type tolerance as one path.
const inline = inlineEffects();

const effects = computed<OrielEffect[]>(() => {
    const shared = page.props.oriel as { effects?: OrielEffect[] } | undefined;

    return [...(shared?.effects ?? []), ...inline.value];
});

// Host chrome strings, resolved server side per locale and shared under oriel.modals; the English
// literals are the fallback.
const chrome = computed(() => {
    const shared = page.props.oriel as { modals?: OrielModalsChrome } | undefined;
    const modals = shared?.modals ?? {};

    return {
        close: modals.close ?? "Close",
        loading: modals.loading ?? "Loading",
        fetchError: modals.fetchError ?? "This form could not be loaded.",
        fetchRetry: modals.fetchRetry ?? "Try again",
        cancel: modals.cancel ?? "Cancel",
    };
});

/**
 * The refresh effect: reload one region and nothing else.
 *
 * It lives in this host because effects are consumed here, and one switch keeps the seen-id dedupe
 * and unknown-type tolerance for every effect whatever carried it. A separate effects host would
 * need its own seen set over the same list, and two seen sets are how every effect gets consumed
 * twice; consumption must happen exactly once, so there is one consumer. This component is the
 * effects host that also owns the modal stack.
 *
 * `router.reload` is an ordinary Inertia visit, outside the non-visit seam, the partial mechanism
 * a table's state change uses. An unknown region name warns in development and does nothing, since
 * an effect may outlive the page shape that raised it.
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

    router.reload(orielFollowUp({
        only: [orielRegionPropPath(region)],
        headers: orielBackgroundHeaders(activeOrielDeferredRegistry()),
        preserveErrors: true,
    }));
}

/**
 * The window event: fire a DOM CustomEvent so the host application's JavaScript learns something
 * happened. This effect's whole job is to leave Oriel: nothing interprets the name or payload, and
 * nothing executes, since `detail` is data for listeners the host registered. The server already
 * checked the name cannot shadow a native DOM event.
 *
 * `bubbles` stays false: the event is dispatched on window, where a `.window`-style listener sits,
 * and bubbling from the top reaches nothing further.
 *
 * An effect with no name is ignored with a development warning, as `refresh` treats a nameless
 * region.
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

// Each effect is acted on once, guarded by its server id. The record lives in `lib/effects`, so
// the guarantee is once rather than once per host lifetime; see that module.
function consume(list: OrielEffect[]): void {
    for (const effect of list) {
        if (! shouldConsumeEffect(effect.id)) {
            continue;
        }

        switch (effect.type) {
            case "open-modal":
                // Prefill is opt-in, derived as for a clicked modal: a chained modal carries its
                // data inline as field defaults and fetches nothing, while a server-opened modal
                // that declares prefill honours it through the shared resolver.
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
            case "fill-modal":
                // The target is a parent modal's action key. An effect can outlive the modal it
                // names, so a miss warns in development and does nothing.
                if (!fillOpenModal(effect.target, effect.values) && isDev()) {
                    console.warn(`[oriel] Ignoring a fill-modal effect for "${effect.target}", which names no open modal.`);
                }

                break;
            case "close-notification":
                // Silent on an id not on screen: a toast that dismissed itself before the handler
                // ran is ordinary, not an author error.
                if (effect.target !== undefined) {
                    closeNotification(effect.target);
                }

                break;
            default:
                // Tolerance extended to effects: warn once in development and ignore an
                // unrecognised type.
                if (isDev()) {
                    console.warn(`[oriel] Ignoring an unknown effect type "${effect.type}".`);
                }
        }
    }
}

// onMounted first, then watch: an effect present at first render (the flash, redirect and remount
// path every effect takes) is processed once the host mounts, and later arrivals by the watch, as
// OrielToaster does.
onMounted(() => {
    consume(effects.value);
    drainInline();
});

// The host lives in the persistent shell, so a modal would outlive its page; a visit to another
// path empties the stack, as v5's page change drops the Livewire page and its modals. Keyed on the
// path of page.url: a table's query inside a modal, a partial reload and a preserveUrl round trip
// leave it alone, and every page is one Inertia component, so the component never changes. One
// watch, so the clear runs before the effects of the same answer open the next page's modal.
const path = computed(() => (page.url === undefined ? undefined : new URL(page.url, "http://oriel.invalid").pathname));

watch([path, effects], ([next, list], [previous]) => {
    if (next !== previous) {
        closeAll();
    }

    consume(list);
    drainInline();
});

// The inline bag's effects are this host's alone, so what it has consumed leaves the bag.
function drainInline(): void {
    if (inline.value.length > 0) {
        inline.value = [];
    }
}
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
        :parent="modal.parent"
        :mounted="modal.mounted"
        :chrome="chrome"
        :closing="modal.closing"
        @close="close(modal.id)"
        @close-all="beginCloseAll()"
    />
</template>
