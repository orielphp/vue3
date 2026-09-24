<script setup lang="ts">
import { usePage } from "@inertiajs/vue3";
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from "vue";
import OrielRegionSkeleton from "@/components/region/OrielRegionSkeleton.vue";
import { useOrielDeferredRegistry, useOrielReloadScope } from "@/composables/orielDeferred";
import { orielFormKey } from "@/composables/orielForm";
import { isDev, type OrielNode } from "@/protocol";

/**
 * What a withheld container draws in place of its content (ADR-0099 member 10):
 * the deferred region's own skeleton, announced the same way, asking for the
 * content once it enters the viewport, as v5.8.0's schema deferral does.
 *
 * Its OWN IntersectionObserver rather than Inertia's WhenVisible, because
 * WhenVisible disconnects in `onFinish` even when the request failed (ADR-0070
 * D4a). This one keeps observing, so leaving the viewport and coming back
 * retries, which is v5's rule (`schemas/resources/js/index.js:129-131`).
 */
const props = defineProps<{
    /** The withheld container's own node: its key names it, and a new object means a new response. */
    node: OrielNode;
}>();

const registry = useOrielDeferredRegistry();
const scope = useOrielReloadScope();
// Inside a form, the form decides how the content is fetched (ADR-0103).
const form = inject(orielFormKey, undefined);
const page = usePage();
const skeleton = ref<InstanceType<typeof OrielRegionSkeleton> | null>(null);

// The region skeleton's own shared chrome, so the two placeholders say the same
// thing in every locale (ADR-0070 D3).
const label = computed<string>(() => {
    const shared = page.props.oriel as { regions?: { loading?: string } } | undefined;

    return shared?.regions?.loading ?? "Loading…";
});

let observer: IntersectionObserver | undefined;
let onScreen = false;

function ask(renew: boolean): void {
    const key = props.node.key;

    if (registry === undefined || scope === undefined || key === undefined) {
        if (isDev()) {
            console.warn(`[oriel] A withheld "${props.node.type}" cannot load: it needs a key and an OrielPage to reload.`);
        }

        return;
    }

    registry.request(key, scope, renew, form?.followUp);
}

onMounted(() => {
    const element = skeleton.value?.$el as Element | undefined;

    if (element === undefined) {
        return;
    }

    observer = new IntersectionObserver((entries) => {
        onScreen = entries.some((entry) => entry.isIntersecting);

        if (onScreen) {
            ask(false);
        }
    });

    observer.observe(element);
});

// A newer response that still withholds this container while it is on screen.
// The observer does not fire again for a box that never left the viewport, so
// the ask is renewed here, and a follow-up sent from the older page state is
// replaced rather than left to land after it.
watch(
    () => props.node,
    () => {
        if (onScreen) {
            ask(true);
        }
    },
);

// A follow-up Inertia cancelled while this was on screen is asked for again at
// the next response; off screen, the observer asks when it comes back.
watch(
    () => registry?.responses.value,
    () => {
        const key = props.node.key;

        if (onScreen && key !== undefined && registry?.isOwed(key) === true) {
            ask(false);
        }
    },
);

onBeforeUnmount(() => {
    observer?.disconnect();

    if (props.node.key !== undefined) {
        registry?.arrived(props.node.key);
    }
});
</script>

<template>
    <OrielRegionSkeleton ref="skeleton" :label="label" data-oriel-withheld />
</template>
