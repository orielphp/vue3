<script setup lang="ts">
import { ref } from "vue";
import OrielGlobalSearch from "@/components/OrielGlobalSearch.vue";
import OrielHookSlot from "@/components/OrielHookSlot";
import type { OrielShellSearch } from "@/components/OrielShell.vue";
import { cn } from "@/lib/utils";

/**
 * The shell's global search with its four hook points, v5's `fi-global-search-ctn`: before and after
 * the container, start and end inside it. Internal: never registered or exported (ADR-0016).
 */
const props = defineProps<{
    url: string;
    search: OrielShellSearch & { keyBindings: string[] };
    resultsMinWidth?: string;
    /** `column` stacks start and end around the field (the sidebar), `row` lines them up (the top bar). */
    layout: "column" | "row";
    containerClass?: string;
    fieldClass?: string;
    /** On the before and after boxes: the sidebar hides them in its icon rail. */
    outerClass?: string;
}>();

const field = ref<InstanceType<typeof OrielGlobalSearch> | null>(null);

defineExpose({ focus: () => field.value?.focus() });
</script>

<template>
    <OrielHookSlot name="global-search-before" contained :class="cn('px-0 py-0', props.outerClass)" />
    <div :class="cn('flex items-center gap-2', props.layout === 'column' && 'flex-col items-stretch gap-1', props.containerClass)" data-slot="global-search-container">
        <OrielHookSlot name="global-search-start" />
        <OrielGlobalSearch ref="field" :url="url" v-bind="search" :results-min-width="resultsMinWidth" :class="cn('min-w-0 flex-1', props.fieldClass)" />
        <OrielHookSlot name="global-search-end" />
    </div>
    <OrielHookSlot name="global-search-after" contained :class="cn('px-0 py-0', props.outerClass)" />
</template>
