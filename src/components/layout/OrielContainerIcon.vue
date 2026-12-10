<script setup lang="ts">
import { computed } from "vue";
import { customColorClass } from "@/lib/customColor";
import { iconSizeClass } from "@/lib/displayTuners";
import { ownEntry } from "@/lib/ownEntry";
import { resolveIcon } from "@/lib/iconRegistry";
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

/*
 * Important, because the callout's vendored alert colours a direct svg child `text-current` at
 * (0,1,1), which beats a plain colour class. Spelled out so the host's class scan finds each one.
 */
const COLOR_CLASS: Record<string, string> = {
    primary: "text-primary!",
    gray: "text-muted-foreground!",
    danger: "text-destructive!",
    success: "text-success!",
    warning: "text-warning-text!",
    info: "text-info!",
};

const colorClass = computed(() => {
    const binding = props.color === undefined ? undefined : customColorClass(props.color);

    return (props.color === undefined ? undefined : ownEntry(COLOR_CLASS, props.color)) ?? (binding === undefined ? "text-muted-foreground" : `${binding} text-(color:--oriel-color-text)!`);
});
</script>

<template>
    <component
        :is="component"
        v-if="component"
        aria-hidden="true"
        :class="cn('shrink-0', iconSizeClass(props.size ?? 'lg'), colorClass, props.class)"
    />
</template>
