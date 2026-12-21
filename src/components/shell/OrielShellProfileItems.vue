<script setup lang="ts">
import { provide } from "vue";
import OrielShellProfileItem from "@/components/shell/OrielShellProfileItem.vue";
import { orielRegionNameKey, orielRegionsKey } from "@/composables/orielPage";
import { useOrielHooks } from "@/composables/orielHooks";
import type { OrielNode } from "@/protocol";

/**
 * The actions a `user-menu.profile.*` hook sent, drawn as items of the user menu: v5 draws the
 * hook's markup in the menu, and a menu is a list of items, so the point takes actions only (core
 * refuses the rest, and an action that confirms). The region is provided here and read by each
 * item, since a component does not inject what it provides itself. Internal: never registered or exported.
 */
const props = defineProps<{ nodes: OrielNode[]; region: string }>();
const emit = defineEmits<{ select: [] }>();

provide(orielRegionNameKey, props.region);
provide(orielRegionsKey, useOrielHooks().regions);
</script>

<template>
    <template v-for="node in nodes" :key="node.key">
        <OrielShellProfileItem v-if="node.type === 'action'" :node="node" @select="emit('select')" />
    </template>
</template>
