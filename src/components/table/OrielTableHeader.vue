<script setup lang="ts">
import { computed } from "vue";
import OrielAction from "@/components/OrielAction.vue";
import OrielActionGroup from "@/components/OrielActionGroup.vue";
import OrielBulkAction from "@/components/table/OrielBulkAction.vue";
import type { SelectionPayload } from "@/composables/orielSelection";
import type { OrielNode } from "@/protocol";

/**
 * The table header region: the heading, its description, and the action row that reads as the
 * heading's controls.
 *
 * Chrome outside the row model: it renders the same above a real table or the columns-layout
 * record list, and on a table with no rows, since a heading naming an empty collection still names
 * it. v5's header likewise ignores the record count and precedes the content container.
 *
 * This slot's actions are always visible; the toolbar's slot is where a bulk action lives,
 * revealed by a selection. A header action needing the selection is a plain action carrying
 * `accessesSelectedRecords`, mounted and merely disabled while nothing is selected, the one node
 * type here that reads the selection.
 */
const props = defineProps<{
    heading?: string;
    /** `h2`, or `h3` inside a modal: the table works the level out from where it sits. */
    headingTag: string;
    description?: string;
    actions: OrielNode[];
    // "bottom" keeps the actions under the heading at every width; absent is v5's Adaptive, beside
    // it from `sm` up.
    actionsPosition?: string;
    selectionPayload: () => SelectionPayload;
    selectionCount: number;
    clearSelection: () => void;
}>();

const carriesSelection = (node: OrielNode): boolean =>
    node.type === "action" && node.props?.accessesSelectedRecords === true;

const isBottom = computed(() => props.actionsPosition === "bottom");
</script>

<template>
    <div
        data-slot="table-header-region"
        :data-actions-position="props.actionsPosition ?? 'adaptive'"
        class="flex flex-col gap-3 pb-4"
        :class="{ 'sm:flex-row sm:items-center': !isBottom }"
    >
        <div v-if="props.heading !== undefined || props.description !== undefined" class="flex flex-col gap-1">
            <component :is="props.headingTag" v-if="props.heading !== undefined" data-slot="table-heading" class="text-base font-semibold text-foreground">
                {{ props.heading }}
            </component>

            <p v-if="props.description !== undefined" data-slot="table-description" class="text-sm text-muted-foreground">
                {{ props.description }}
            </p>
        </div>

        <div
            v-if="props.actions.length > 0"
            data-slot="table-header-actions"
            class="flex flex-wrap items-center gap-2"
            :class="{ 'sm:ms-auto': !isBottom }"
        >
            <template v-for="(node, index) in props.actions" :key="node.key ?? `header-${index}`">
                <OrielBulkAction
                    v-if="carriesSelection(node)"
                    :node="node"
                    :payload="props.selectionPayload"
                    :count="props.selectionCount"
                    :on-completed="props.clearSelection"
                    disabled-when-empty
                />

                <OrielActionGroup v-else-if="node.type === 'action-group'" :node="node" />

                <OrielAction v-else :node="node" />
            </template>
        </div>
    </div>
</template>
