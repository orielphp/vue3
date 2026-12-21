<script setup lang="ts">
import { Check, Minus } from "@lucide/vue";
import { Checkbox } from "@/components/ui/checkbox";
import type { TableSortState } from "@/composables/orielTableState";
import type { TableTr } from "@/lib/tableTranslations";
import OrielTableSortControl from "@/components/table/OrielTableSortControl.vue";

// The select-all-on-page checkbox and the sort control for a body that has no header row to hold
// them: columns-layout mode, and a stacked table below the sm breakpoint. The checkbox carries a
// visible label, which v5's does not: bare, it sits right before "Sort by" and reads as a checkbox
// labelled "Sort by", a defect an aria-label hides from axe because the accessible name is already
// correct. The separator keeps the two groups apart.
defineProps<{
    hasPageCheckbox: boolean;
    hasSelection: boolean;
    headerState: boolean | "indeterminate";
    // The checkbox's name and, past the selection cap, why it is disabled. Absent means the
    // ordinary label and an enabled box.
    pageLabel?: string;
    pageRefusedTitle?: string;
    sortableColumns: { key: string; label?: string }[];
    sort?: TableSortState;
    setSort: (column: string | undefined, direction: "asc" | "desc") => void;
    tr: TableTr;
    onTogglePage: () => void;
}>();
</script>

<template>
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border py-3" data-slot="table-layout-header">
        <label v-if="hasPageCheckbox" class="flex items-center gap-2 text-sm text-muted-foreground">
            <Checkbox
                :model-value="headerState"
                :aria-label="pageLabel ?? tr('selectPage', 'Select all on this page')"
                :title="pageRefusedTitle"
                :disabled="pageRefusedTitle !== undefined"
                data-slot="table-select-page"
                @update:model-value="onTogglePage()"
            >
                <Minus v-if="headerState === 'indeterminate'" class="size-3.5" />
                <Check v-else class="size-3.5" />
            </Checkbox>
            <span>{{ tr("selectPage", "Select all on this page") }}</span>
        </label>
        <OrielTableSortControl
            v-if="sortableColumns.length > 0"
            :columns="sortableColumns"
            :sort="sort"
            :set-sort="setSort"
            :tr="tr"
            :class="hasSelection ? 'sm:border-s sm:border-border sm:ps-4' : undefined"
        />
    </div>
</template>
