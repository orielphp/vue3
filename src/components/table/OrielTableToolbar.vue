<script setup lang="ts">
import { ListFilter } from "@lucide/vue";
import { computed, onMounted, ref, watch } from "vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TableFilterState, TableSearchState } from "../../composables/orielTableState";
import type { TableTr } from "../../lib/tableTranslations";
import { isDev, type OrielNode } from "../../protocol";
import OrielAction from "../OrielAction.vue";
import OrielBulkAction from "./OrielBulkAction.vue";

// The sentinel value for a filter's "Any" option: the vendored select forbids
// an empty item value, so this stands in for "no selection" and maps back to
// clearing the filter.
const ANY_VALUE = "__any";

// The search and filter wire state, the active-filter count, the composable
// mutators the toolbar drives, the parent's string resolver, and the toolbar
// actions plus the live selection they act on (ADR-0019).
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
    selectionKeys: string[];
    clearSelection: () => void;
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

// Plain actions render always (ADR-0019 D4); bulk actions render only once a
// selection exists. A group or an unknown type is not presented in v1 (grouped
// toolbar presentation is deferred), so it is tolerated rather than rendered.
const plainActions = computed(() => props.toolbarActions.filter((node) => node.type === "action"));
const bulkActions = computed(() => props.toolbarActions.filter((node) => node.type === "bulk-action"));

const selectedLabel = computed(() =>
    props.tr("selectedCount", ":count selected").replaceAll(":count", String(props.selectionCount)),
);

onMounted(() => {
    if (!isDev()) {
        return;
    }

    for (const node of props.toolbarActions) {
        if (node.type !== "action" && node.type !== "bulk-action") {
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
        <div v-if="props.search?.enabled" data-slot="table-search" class="max-w-xs flex-1">
            <Input
                :model-value="searchTerm"
                type="search"
                :placeholder="props.tr('search', 'Search')"
                :aria-label="props.tr('search', 'Search')"
                class="w-full"
                @update:model-value="onSearchInput"
            />
        </div>

        <div class="ml-auto flex items-center gap-2" data-slot="table-toolbar-actions">
            <template v-if="props.selectionCount > 0">
                <span data-slot="table-selection-count" class="text-sm text-muted-foreground">{{ selectedLabel }}</span>
                <Button variant="ghost" size="sm" data-slot="table-clear-selection" @click="props.clearSelection">
                    {{ props.tr('clearSelection', 'Clear selection') }}
                </Button>
                <OrielBulkAction
                    v-for="(node, index) in bulkActions"
                    :key="node.key ?? `bulk-${index}`"
                    :node="node"
                    :keys="props.selectionKeys"
                    :count="props.selectionCount"
                />
            </template>

            <OrielAction
                v-for="(node, index) in plainActions"
                :key="node.key ?? `toolbar-${index}`"
                :node="node"
            />

            <Popover v-if="props.filters.length > 0">
                <PopoverTrigger as-child>
                    <Button variant="outline" size="sm" data-slot="table-filters-trigger">
                        <ListFilter class="size-4" />
                        {{ props.tr('filters', 'Filters') }}
                        <span
                            v-if="props.activeFilterCount > 0"
                            data-slot="table-filters-count"
                            class="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs text-primary-foreground"
                        >
                            {{ props.activeFilterCount }}
                        </span>
                    </Button>
                </PopoverTrigger>
                <PopoverContent class="w-72" data-slot="table-filters">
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
        </div>
    </div>
</template>
