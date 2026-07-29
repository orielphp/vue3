<script setup lang="ts">
import { computed } from "vue";
import OrielAction from "@/components/OrielAction.vue";
import OrielActionGroup from "@/components/OrielActionGroup.vue";
import OrielBulkAction from "@/components/table/OrielBulkAction.vue";
import type { SelectionPayload } from "@/composables/orielSelection";
import type { OrielNode } from "@/protocol";

/**
 * The table header region (ADR-0044 H1): the heading, its description, and the
 * action row that reads as the heading's own controls.
 *
 * It is chrome OUTSIDE the row model, which is the whole reason it is a region
 * of its own rather than more toolbar. It renders identically whether the body
 * below it is a real table or the columns-layout record list that emits no
 * `<table>` element at all, and it renders on a table with no rows, because a
 * heading naming an empty collection is still naming it. v5 reaches the same
 * place: its `$hasHeader` carries no record-count term and its header block
 * precedes the content container without consulting `$hasContentLayout`.
 *
 * The two action slots are not interchangeable. This one is always visible; the
 * toolbar's is where a bulk action lives, because a bulk action is REVEALED by
 * a selection. A header action that needs the selection is a plain action
 * carrying `accessesSelectedRecords` (ADR-0040 S1), which stays mounted and is
 * merely disabled while nothing is selected, and that is the one node type here
 * that reads the selection at all.
 */
const props = defineProps<{
    heading?: string;
    description?: string;
    actions: OrielNode[];
    // "bottom" keeps the actions under the heading at every width; the absent
    // default is v5's Adaptive, which floats them beside it from `sm` up.
    actionsPosition?: string;
    selectionPayload: () => SelectionPayload;
    selectionCount: number;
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
            <h3 v-if="props.heading !== undefined" data-slot="table-heading" class="text-base font-semibold text-foreground">
                {{ props.heading }}
            </h3>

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
                    disabled-when-empty
                />

                <OrielActionGroup v-else-if="node.type === 'action-group'" :node="node" />

                <OrielAction v-else :node="node" />
            </template>
        </div>
    </div>
</template>
