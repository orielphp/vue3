<script setup lang="ts">
import { computed } from "vue";
import { iconSizeClass } from "@/lib/displayTuners";
import { resolveIcon } from "@/lib/iconRegistry";
import { textColorClass } from "@/lib/colorVariant";
import { cn } from "@/lib/utils";

/**
 * The icon on a CONTAINER's header (ADR-0086): one component behind `section`,
 * `callout` and `empty-state`, which is the whole reason the chrome is built
 * before the two components that consume it.
 *
 * It is DECORATIVE by construction, and that is the property the three
 * containers rely on. Each one's accessible name comes from its heading, so an
 * icon beside that heading is `aria-hidden` and contributes nothing — which is
 * also what keeps a collapsible section's trigger name unchanged when an icon
 * is added to its header (ADR-0028 L5, discharged and then asserted live).
 *
 * An unknown icon name resolves to null and renders nothing, the ADR-0002
 * tolerant runtime the registry already applies everywhere else.
 */
const props = defineProps<{
    icon?: string;
    color?: string;
    /** One of the shared icon sizes; the container passes its own default. */
    size?: string;
    class?: string;
}>();

const component = computed(() => (props.icon ? resolveIcon(props.icon) : null));
</script>

<template>
    <component
        :is="component"
        v-if="component"
        aria-hidden="true"
        :class="cn('shrink-0', iconSizeClass(props.size ?? 'lg'), textColorClass(props.color) || 'text-muted-foreground', props.class)"
    />
</template>
