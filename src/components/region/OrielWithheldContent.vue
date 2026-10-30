<script setup lang="ts">
import { usePage } from "@inertiajs/vue3";
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from "vue";
import OrielRegionSkeleton from "@/components/region/OrielRegionSkeleton.vue";
import { useOrielDeferredRegistry, useOrielReloadScope } from "@/composables/orielDeferred";
import { orielFormKey } from "@/composables/orielForm";
import { isDev, type OrielNode } from "@/protocol";

/**
 * What a withheld container draws in place of its content: the deferred region's skeleton,
 * announced the same way, asking for the content once it enters the viewport, as v5's schema
 * deferral does.
 *
 * Its own IntersectionObserver rather than Inertia's WhenVisible, which disconnects in `onFinish`
 * even when the request failed. This one keeps observing, so leaving the viewport and returning
 * retries, v5's rule.
 */
const props = defineProps<{
    /**
     * The withheld container's own node: its key names it, and a new object means a new
     * response.
     */
    node: OrielNode;
}>();

const registry = useOrielDeferredRegistry();
const scope = useOrielReloadScope();
// Inside a form, the form decides how the content is fetched.
const form = inject(orielFormKey, undefined);
const page = usePage();
const skeleton = ref<InstanceType<typeof OrielRegionSkeleton> | null>(null);

// The region skeleton's shared chrome, so the two placeholders say the same thing in every locale.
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

// A newer response that still withholds this container while it is on screen: the observer does
// not fire again for a box that never left the viewport, so the ask is renewed here, replacing a
// follow-up sent from the older page state.
watch(
    () => props.node,
    () => {
        if (onScreen) {
            ask(true);
        }
    },
);

// A follow-up Inertia cancelled while on screen is asked for again at the next response; off
// screen, the observer asks when it returns.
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
