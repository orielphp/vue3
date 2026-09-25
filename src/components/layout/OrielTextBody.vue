<script setup lang="ts">
import { computed } from "vue";
import { iconSizeClass } from "@/lib/displayTuners";
import { resolveIcon } from "@/lib/iconRegistry";
import { cn } from "@/lib/utils";

/**
 * The inside of a stateless text node: its words and optional decorative icon, shared by
 * `OrielText`'s tooltipped and untooltipped branches, as `OrielTableTextBody` is for the table
 * cell.
 */
const props = defineProps<{
    content?: string;
    icon?: string;
    iconPosition?: string;
    iconSize?: string;
}>();

const component = computed(() => (props.icon ? resolveIcon(props.icon) : null));
const after = computed(() => props.iconPosition === "after");
const iconClass = computed(() => cn("shrink-0", iconSizeClass(props.iconSize ?? "md")));
</script>

<template>
    <component :is="component" v-if="component && !after" :class="iconClass" aria-hidden="true" />
    <span>{{ content }}</span>
    <component :is="component" v-if="component && after" :class="iconClass" aria-hidden="true" />
</template>
