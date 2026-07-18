<script setup lang="ts">
import { ListFilter } from "@lucide/vue";
import { computed, onMounted, ref, watch } from "vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TableFilterState, TableSearchState } from "@/composables/orielTableState";
import { nodeHasBulkAction } from "@/lib/bulkActions";
import type { SelectionPayload } from "@/composables/orielSelection";
import type { TableTr } from "@/lib/tableTranslations";
import { isDev, type OrielNode } from "@/protocol";
import OrielAction from "@/components/OrielAction.vue";
import OrielColumnManager from "./OrielColumnManager.vue";
import OrielTableBulkActionsMenu from "./OrielTableBulkActionsMenu.vue";

// The sentinel value for a filter's "Any" option: the vendored select forbids
// an empty item value, so this stands in for "no selection" and maps back to
// clearing the filter.
const ANY_VALUE = "__any";

// The search and filter wire state, the active-filter count, the composable
// mutators the toolbar drives, the parent's string resolver, and the toolbar
// actions plus the live selection the bulk menu acts on (ADR-0019, ADR-0020).
const props = defineProps<{
    search?: TableSearchState;
    filters: TableFilterState[];
    activeFilterCount: number;
    setSearch: (term: string) => void;
    setFilter: (name: string, value: string | null) => void;
    resetFilters: () => void;
    tr: TableTr;
    toolbarActions: OrielNode[];
    selectionCount: number;
    selectionPayload: () => SelectionPayload;
    // The column manager (ADR-0025), owned by OrielTable and threaded through to
    // the A1 right slot. Always supplied by the sole consumer (OrielTable).
    columnManagerActive: boolean;
    columnManagerColumns: { key: string; label?: string }[];
    isColumnHidden: (key: string) => boolean;
    toggleColumn: (key: string) => void;
    resetColumns: () => void;
}>();

// The search box is seeded from the server-rendered value and resynced when the
// server returns a new one; user input navigates through the debounced setter.
const searchTerm = ref(props.search?.value ?? "");
watch(
    () => props.search?.value,
    (value) => {
        searchTerm.value = value ?? "";
    },
);

// Plain actions render always (ADR-0019 D4); bulk actions collect behind the
// "Bulk actions" menu, which the template mounts only once a selection exists
// (ADR-0020). A flat bulk action and an action group that holds bulk actions
// both feed that menu (the group renders as a labelled section, ADR-0015); an
// unknown type is tolerated rather than rendered.
const plainActions = computed(() => props.toolbarActions.filter((node) => node.type === "action"));
const bulkActions = computed(() => props.toolbarActions.filter(nodeHasBulkAction));

const filtersLabel = computed(() => props.tr("filters", "Filters"));

onMounted(() => {
    if (!isDev()) {
        return;
    }

    for (const node of props.toolbarActions) {
        if (node.type !== "action" && !nodeHasBulkAction(node)) {
            console.warn(
                `[oriel] Ignoring an unsupported toolbar action node type "${node.type}"; the toolbar renders standalone actions and bulk actions in v1.`,
            );
        }
    }
});

function onSearchInput(value: string | number): void {
    searchTerm.value = String(value);
    props.setSearch(String(value));
}

function onFilter(name: string, value: unknown): void {
    const selected = String(value);

    props.setFilter(name, selected === ANY_VALUE ? null : selected);
}
</script>

<template>
    <div class="flex flex-wrap items-center gap-2 pb-4">
        <!-- Bulk actions collect behind one trigger, pinned to the leading edge,
        surfacing only once a selection exists (ADR-0020, Filament placement). -->
        <OrielTableBulkActionsMenu
            v-if="props.selectionCount > 0 && bulkActions.length > 0"
            :nodes="bulkActions"
            :payload="props.selectionPayload"
            :count="props.selectionCount"
            :label="props.tr('bulkActions', 'Bulk actions')"
        />

        <!-- The trailing group: any plain actions, then the search box, then the
        icon-only filter trigger (ADR-0012 A1 home, restyled to Filament). -->
        <div class="ml-auto flex items-center gap-2" data-slot="table-toolbar-actions">
            <OrielAction
                v-for="(node, index) in plainActions"
                :key="node.key ?? `toolbar-${index}`"
                :node="node"
            />

            <div v-if="props.search?.enabled" data-slot="table-search" class="w-full sm:w-64">
                <Input
                    :model-value="searchTerm"
                    type="search"
                    :placeholder="props.tr('search', 'Search')"
                    :aria-label="props.tr('search', 'Search')"
                    class="w-full"
                    @update:model-value="onSearchInput"
                />
            </div>

            <Popover v-if="props.filters.length > 0">
                <PopoverTrigger as-child>
                    <Button
                        variant="outline"
                        size="icon"
                        class="relative"
                        data-slot="table-filters-trigger"
                        :aria-label="filtersLabel"
                        :title="filtersLabel"
                    >
                        <ListFilter class="size-4" />
                        <span
                            v-if="props.activeFilterCount > 0"
                            data-slot="table-filters-count"
                            class="absolute -right-1.5 -top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none text-primary-foreground"
                        >
                            {{ props.activeFilterCount }}
                        </span>
                    </Button>
                </PopoverTrigger>
                <PopoverContent class="w-72" data-slot="table-filters" align="end">
                    <div class="flex flex-col gap-3">
                        <div v-for="filter in props.filters" :key="filter.name" class="flex flex-col gap-1.5">
                            <label class="text-sm font-medium">{{ filter.label }}</label>
                            <Select
                                :model-value="filter.value ?? ANY_VALUE"
                                @update:model-value="(value) => onFilter(filter.name, value)"
                            >
                                <SelectTrigger class="w-full" :aria-label="filter.label">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem :value="ANY_VALUE">{{ props.tr('filterAny', 'Any') }}</SelectItem>
                                    <SelectItem
                                        v-for="option in filter.options"
                                        :key="option.value"
                                        :value="option.value"
                                    >
                                        {{ option.label }}
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <Button
                            v-if="props.activeFilterCount > 0"
                            variant="ghost"
                            size="sm"
                            data-slot="table-filters-reset"
                            @click="props.resetFilters"
                        >
                            {{ props.tr('filtersReset', 'Reset filters') }}
                        </Button>
                    </div>
                </PopoverContent>
            </Popover>

            <!-- The column manager (ADR-0025) sits at the tail of the A1 right
            slot, after search and filters. -->
            <OrielColumnManager
                v-if="props.columnManagerActive"
                :columns="props.columnManagerColumns"
                :is-hidden="props.isColumnHidden"
                :toggle="props.toggleColumn"
                :reset="props.resetColumns"
                :tr="props.tr"
            />
        </div>
    </div>
</template>
