<script setup lang="ts">
import { computed } from "vue";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TableSortState } from "@/composables/orielTableState";
import type { TableTr } from "@/lib/tableTranslations";

/**
 * The columns-layout sort control (ADR-0034 L1, as-built amendment).
 *
 * Columns-layout mode deletes the header, and with it the click-to-sort
 * affordance. ADR-0034 recorded that v5 therefore offers no sort UI at all in
 * this mode. Reading the source proved otherwise: v5 renders exactly this pair
 * of selects in its content header, gated on there being a sortable column, and
 * entangled to the very same sort state a header click would write. So this is
 * PARITY rather than an Oriel addition, and the ADR's verified-behaviour
 * section is corrected rather than diverged from.
 *
 * Both selects drive the existing URL sort state through the table's own
 * toggleSort/setSort handlers, so a sort chosen here is bookmarkable, survives
 * a reload, and is governed by the same ADR-0011 whitelist as any other.
 */
interface SortableColumn {
    key: string;
    label?: string;
}

const props = defineProps<{
    columns: SortableColumn[];
    sort?: TableSortState;
    setSort: (column: string | undefined, direction: "asc" | "desc") => void;
    tr: TableTr;
}>();

const byLabel = computed(() => props.tr("sortBy", "Sort by"));
const noneLabel = computed(() => props.tr("sortNone", "Default order"));
const directionLabel = computed(() => props.tr("sortDirection", "Direction"));

// The empty option needs a non-empty value: a Select item with an empty string
// value is unselectable in reka, and the sentinel never reaches the URL because
// it is mapped back to undefined here.
const NONE = "__none__";

const activeColumn = computed(() => props.sort?.column ?? NONE);
const activeDirection = computed<"asc" | "desc">(() => (props.sort?.direction === "desc" ? "desc" : "asc"));

function onColumn(value: unknown): void {
    const key = String(value);

    props.setSort(key === NONE ? undefined : key, activeDirection.value);
}

function onDirection(value: unknown): void {
    if (props.sort?.column === undefined) {
        return;
    }

    props.setSort(props.sort.column, String(value) === "desc" ? "desc" : "asc");
}
</script>

<template>
    <div class="flex flex-wrap items-center gap-2" data-slot="table-sort-control">
        <label class="flex items-center gap-2 text-sm text-muted-foreground">
            <span>{{ byLabel }}</span>
            <Select :model-value="activeColumn" @update:model-value="onColumn">
                <SelectTrigger class="h-8 min-w-0" :aria-label="byLabel" data-slot="table-sort-column">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem :value="NONE">{{ noneLabel }}</SelectItem>
                    <SelectItem v-for="column in columns" :key="column.key" :value="column.key">
                        {{ column.label ?? column.key }}
                    </SelectItem>
                </SelectContent>
            </Select>
        </label>

        <!--
          The direction select appears only once a column is chosen, matching
          v5's x-show="column": a direction with nothing to order by is a
          control that cannot do anything, and hiding it is better than
          disabling it because there is no state to explain.
        -->
        <label v-if="sort?.column !== undefined" class="flex items-center gap-2 text-sm text-muted-foreground">
            <span class="sr-only">{{ directionLabel }}</span>
            <Select :model-value="activeDirection" @update:model-value="onDirection">
                <SelectTrigger class="h-8 min-w-0" :aria-label="directionLabel" data-slot="table-sort-direction">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="asc">{{ tr("sortAscending", "Ascending") }}</SelectItem>
                    <SelectItem value="desc">{{ tr("sortDescending", "Descending") }}</SelectItem>
                </SelectContent>
            </Select>
        </label>
    </div>
</template>
