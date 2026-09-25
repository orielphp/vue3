<script setup lang="ts">
import { computed } from "vue";
import { iconSizeClass } from "@/lib/displayTuners";
import { resolveIcon } from "@/lib/iconRegistry";
import { textColorClass } from "@/lib/colorVariant";
import { cn } from "@/lib/utils";

/**
 * The icon on a container's header: one component behind `section`, `callout` and `empty-state`.
 * Decorative by construction: each container's accessible name comes from its heading, so the icon
 * is `aria-hidden`, which also keeps a collapsible section's trigger name unchanged. An unknown
 * icon name resolves to null and renders nothing.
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
