<script setup lang="ts">
import { computed } from "vue";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TableSortState } from "@/composables/orielTableState";
import type { TableTr } from "@/lib/tableTranslations";

/**
 * The columns-layout sort control. That mode has no header, so no click-to-sort; v5 renders this
 * same pair of selects in its content header, gated on a sortable column existing and bound to the
 * same sort state a header click writes, so this is parity. Both selects drive the URL sort state
 * through the table's toggleSort and setSort, so a sort chosen here is bookmarkable, survives a
 * reload and passes the same whitelist.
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

// The empty option needs a non-empty value, since a reka Select item with an empty string is
// unselectable; the sentinel maps back to undefined and never reaches the URL.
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
          The direction select appears only once a column is chosen, as v5's x-show="column": a
          direction with nothing to order by does nothing, and hiding beats disabling since there
          is no state to explain.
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
