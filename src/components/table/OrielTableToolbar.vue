<script setup lang="ts">
import { ListFilter } from "@lucide/vue";
import { computed, onMounted, ref, watch } from "vue";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { filterParamValue, type TableFilterState, type TableSearchState } from "@/composables/orielTableState";
import { nodeHasBulkAction } from "@/lib/bulkActions";
import type { SelectionPayload } from "@/composables/orielSelection";
import type { TableTr } from "@/lib/tableTranslations";
import { isDev, type OrielNode } from "@/protocol";
import OrielAction from "@/components/OrielAction.vue";
import OrielBulkAction from "./OrielBulkAction.vue";
import OrielColumnManager from "./OrielColumnManager.vue";
import OrielTableBulkActionsMenu from "./OrielTableBulkActionsMenu.vue";
import OrielTableFilterSearchable from "./OrielTableFilterSearchable.vue";

// The sentinel value for a filter's "Any" option: the vendored select forbids
// an empty item value, so this stands in for "no selection" and maps back to
// clearing the filter.
const ANY_VALUE = "__any";

// The filter type vocabulary the popover can compose (ADR-0030 D6): the
// untyped select (single or multiple) plus the discriminated ternary and base
// shapes. An unknown type is tolerated: dev-warned and skipped (ADR-0002).
const KNOWN_FILTER_TYPES = [undefined, "ternary", "base"];

// The search and filter wire state, the active-filter count, the composable
// mutators the toolbar drives, the parent's string resolver, and the toolbar
// actions plus the live selection the bulk menu acts on (ADR-0019, ADR-0020).
const props = defineProps<{
    search?: TableSearchState;
    filters: TableFilterState[];
    activeFilterCount: number;
    // Filters buffer in the popover and apply on the Apply button by default
    // (ADR-0030 D5); liveFilters (deferFilters(false)) restores per-change
    // navigation and drops the Apply button.
    liveFilters: boolean;
    setSearch: (term: string) => void;
    setFilter: (name: string, value: string | null) => void;
    applyFilters: (pending: Record<string, string | null>) => void;
    resetFilters: () => void;
    tr: TableTr;
    toolbarActions: OrielNode[];
    selectionCount: number;
    selectionPayload: () => SelectionPayload;
    // ADR-0040 T2: clears the selection after an action that asked to
    // (deselectRecordsAfterCompletion), owned by OrielTable's composable.
    clearSelection: () => void;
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
// ADR-0040 S1 splits the plain actions in two. One carries the selection
// envelope (accessesSelectedRecords) and dispatches through the same path a
// bulk action does; the other is the always-visible button ADR-0019 D4 shipped.
// Both stay mounted at all times, which is what distinguishes a selection-
// carrying ACTION from a BULK ACTION: the bulk one is revealed by a selection,
// this one is merely disabled without it.
const carriesSelection = (node: OrielNode): boolean =>
    node.type === "action" && node.props?.accessesSelectedRecords === true;

const plainActions = computed(() => props.toolbarActions.filter((node) => node.type === "action" && !carriesSelection(node)));
const selectionActions = computed(() => props.toolbarActions.filter(carriesSelection));
const bulkActions = computed(() => props.toolbarActions.filter(nodeHasBulkAction));

const filtersLabel = computed(() => props.tr("filters", "Filters"));

const supportedFilters = computed(() => props.filters.filter((filter) => KNOWN_FILTER_TYPES.includes(filter.type)));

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

    for (const filter of props.filters) {
        if (!KNOWN_FILTER_TYPES.includes(filter.type)) {
            console.warn(`[oriel] Ignoring an unknown filter type "${filter.type}" on the filter "${filter.name}".`);
        }
    }
});

function onSearchInput(value: string | number): void {
    searchTerm.value = String(value);
    props.setSearch(String(value));
}

// The popover's pending buffer (ADR-0030 D5): every control writes its verdict
// here as the URL parameter string; deferred mode applies the whole buffer on
// Apply, live mode navigates per change as before. The buffer reseeds from the
// applied wire state each time the popover opens.
const filtersOpen = ref(false);
const pendingFilters = ref<Record<string, string | null>>({});

function seedPending(): void {
    const pending: Record<string, string | null> = {};

    for (const filter of supportedFilters.value) {
        pending[filter.name] = filterParamValue(filter);
    }

    pendingFilters.value = pending;
}

watch(filtersOpen, (open) => {
    if (open) {
        seedPending();
    }
});

function setPending(name: string, value: string | null): void {
    pendingFilters.value = { ...pendingFilters.value, [name]: value };

    if (props.liveFilters) {
        props.setFilter(name, value);
    }
}

function onSelectFilter(name: string, value: unknown): void {
    const selected = String(value);

    setPending(name, selected === ANY_VALUE ? null : selected);
}

function onBaseFilter(name: string, checked: boolean): void {
    setPending(name, checked ? "1" : null);
}

// A multiple() filter's pending members, split from the comma-joined pending
// string (the spatie convention the server parses).
function pendingMembers(name: string): string[] {
    const pending = pendingFilters.value[name];

    return typeof pending === "string" && pending !== "" ? pending.split(",") : [];
}

function onMemberToggle(name: string, member: string, checked: boolean): void {
    const members = pendingMembers(name).filter((candidate) => candidate !== member);

    if (checked) {
        members.push(member);
    }

    setPending(name, members.length > 0 ? members.join(",") : null);
}

function onApply(): void {
    props.applyFilters({ ...pendingFilters.value });
    filtersOpen.value = false;
}

// The popover reset stays an immediate, complete intent in both modes
// (ADR-0012 D6 scope: search and filters together); the local buffer clears
// with it so the open popover reflects the reset at once.
function onReset(): void {
    pendingFilters.value = Object.fromEntries(supportedFilters.value.map((filter) => [filter.name, null]));
    props.resetFilters();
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
            :on-completed="props.clearSelection"
        />

        <!-- The trailing group: any plain actions, then the search box, then the
        icon-only filter trigger (ADR-0012 A1 home, restyled to Filament). -->
        <div class="ml-auto flex items-center gap-2" data-slot="table-toolbar-actions">
            <OrielAction
                v-for="(node, index) in plainActions"
                :key="node.key ?? `toolbar-${index}`"
                :node="node"
            />

            <!-- ADR-0040 S1: a plain action that carries the selection. Always
            visible, disabled while nothing is selected, and dispatched through
            the same fireOrielBulkAction path a bulk action uses. -->
            <OrielBulkAction
                v-for="(node, index) in selectionActions"
                :key="node.key ?? `selection-${index}`"
                :node="node"
                :payload="props.selectionPayload"
                :count="props.selectionCount"
                disabled-when-empty
                :on-completed="props.clearSelection"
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

            <Popover v-if="props.filters.length > 0" v-model:open="filtersOpen">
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
                        <div
                            v-for="filter in supportedFilters"
                            :key="filter.name"
                            class="flex flex-col gap-1.5"
                            :data-slot="`table-filter-${filter.name}`"
                        >
                            <!-- The base filter: a checkbox row, or a switch row
                            under toggle() (ADR-0030 D6). -->
                            <label
                                v-if="filter.type === 'base'"
                                class="flex items-center gap-2 text-sm font-medium"
                            >
                                <Switch
                                    v-if="filter.toggle"
                                    :model-value="pendingFilters[filter.name] === '1'"
                                    :aria-label="filter.label"
                                    data-slot="table-filter-toggle"
                                    @update:model-value="(checked: boolean) => onBaseFilter(filter.name, checked)"
                                />
                                <Checkbox
                                    v-else
                                    :model-value="pendingFilters[filter.name] === '1'"
                                    :aria-label="filter.label"
                                    data-slot="table-filter-checkbox"
                                    @update:model-value="(checked) => onBaseFilter(filter.name, checked === true)"
                                />
                                <span>{{ filter.label }}</span>
                            </label>

                            <!-- The ternary: a three-option select over the
                            placeholder/true/false labels (ADR-0030 D3/D6). -->
                            <template v-else-if="filter.type === 'ternary'">
                                <label class="text-sm font-medium">{{ filter.label }}</label>
                                <Select
                                    :model-value="pendingFilters[filter.name] ?? ANY_VALUE"
                                    @update:model-value="(value) => onSelectFilter(filter.name, value)"
                                >
                                    <SelectTrigger class="w-full" :aria-label="filter.label">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem :value="ANY_VALUE">{{ filter.placeholder ?? props.tr('filterAny', 'Any') }}</SelectItem>
                                        <SelectItem value="1">{{ filter.trueLabel ?? 'Yes' }}</SelectItem>
                                        <SelectItem value="0">{{ filter.falseLabel ?? 'No' }}</SelectItem>
                                    </SelectContent>
                                </Select>
                            </template>

                            <!-- A searchable() select filter: the popover combobox
                            (ADR-0031 D7) — a filter input over the option list,
                            client-side over the wire options or async through
                            the filter's optionsUrl. -->
                            <OrielTableFilterSearchable
                                v-else-if="filter.searchable"
                                :filter="filter"
                                :pending="pendingFilters[filter.name] ?? null"
                                :set-pending="(value: string | null) => setPending(filter.name, value)"
                                :search-prompt="props.tr('filterSearchPrompt', 'Start typing to search…')"
                                :loading-label="props.tr('filterLoading', 'Loading…')"
                                :no-results-label="props.tr('filterNoResults', 'No results found')"
                                :no-options-label="props.tr('filterNoOptions', 'No options')"
                            />

                            <!-- A multiple() select: a checkbox group, one row per
                            option (ADR-0030 D4/D6). -->
                            <template v-else-if="filter.multiple">
                                <span class="text-sm font-medium">{{ filter.label }}</span>
                                <div class="flex flex-col gap-1.5" role="group" :aria-label="filter.label">
                                    <label
                                        v-for="option in filter.options ?? []"
                                        :key="option.value"
                                        class="flex items-center gap-2 text-sm"
                                    >
                                        <Checkbox
                                            :model-value="pendingMembers(filter.name).includes(option.value)"
                                            data-slot="table-filter-member"
                                            @update:model-value="(checked) => onMemberToggle(filter.name, option.value, checked === true)"
                                        />
                                        <span>{{ option.label }}</span>
                                    </label>
                                </div>
                            </template>

                            <!-- The single select, the ADR-0012 original. -->
                            <template v-else>
                                <label class="text-sm font-medium">{{ filter.label }}</label>
                                <Select
                                    :model-value="pendingFilters[filter.name] ?? ANY_VALUE"
                                    @update:model-value="(value) => onSelectFilter(filter.name, value)"
                                >
                                    <SelectTrigger class="w-full" :aria-label="filter.label">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem :value="ANY_VALUE">{{ props.tr('filterAny', 'Any') }}</SelectItem>
                                        <SelectItem
                                            v-for="option in filter.options ?? []"
                                            :key="option.value"
                                            :value="option.value"
                                        >
                                            {{ option.label }}
                                        </SelectItem>
                                    </SelectContent>
                                </Select>
                            </template>
                        </div>

                        <div class="flex items-center gap-2">
                            <Button
                                v-if="!props.liveFilters"
                                size="sm"
                                data-slot="table-filters-apply"
                                @click="onApply"
                            >
                                {{ props.tr('filtersApply', 'Apply') }}
                            </Button>
                            <Button
                                v-if="props.activeFilterCount > 0"
                                variant="ghost"
                                size="sm"
                                data-slot="table-filters-reset"
                                @click="onReset"
                            >
                                {{ props.tr('filtersReset', 'Reset filters') }}
                            </Button>
                        </div>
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
