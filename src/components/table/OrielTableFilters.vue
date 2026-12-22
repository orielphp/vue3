<script setup lang="ts">
import { computed, inject, provide } from "vue";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { FilterFields, TableFilterState } from "@/composables/orielTableState";
import { createReusableTemplate } from "@vueuse/core";
import { columnSpanClasses, columnStartClasses, gridColumnsClasses } from "@/lib/gridClasses";
import OrielGridContext from "@/components/layout/OrielGridContext";
import type { OrielNode } from "@/protocol";
import { filterSlotKey, filtersFormSchemaKey } from "@/composables/orielTableFilterSlot";
import type { TableTr } from "@/lib/tableTranslations";
import OrielTableFilterSchema from "./OrielTableFilterSchema.vue";
import OrielTableFilterSearchable from "./OrielTableFilterSearchable.vue";

// The filter form body, shared so the same controls, pending buffer and Apply and Reset row render
// identically whichever placement mounts them. Nothing here assumes a Popover or Dialog ancestor.
//
// `filters` is already the caller's supported list: the KNOWN_FILTER_TYPES warning and
// unknown-type skip stay one level up, since which types a host tolerates is every mounter's
// decision.
//
// `pending` is the whole draft buffer keyed by filter name, and `setPending` rewrites one filter's
// whole field map in a single call, never merging, as the state composable replaces a filter's
// whole query-string subtree.
const props = defineProps<{
    filters: TableFilterState[];
    pending: Record<string, FilterFields>;
    setPending: (name: string, fields: FilterFields) => void;
    liveFilters: boolean;
    appliedFilterCount: number;
    onApply: () => void;
    onReset: () => void;
    tr: TableTr;
    // An optional heading above the controls, v5's "Filters" heading. The popover's icon-only
    // trigger already names the affordance, so the toolbar leaves this unset; a placement with no
    // trigger of its own passes one.
    heading?: string;
    // The resolved column count, applied to an inner grid wrapping only the per-filter controls
    // (gridColumnsClasses, OrielGridContext's literal-class table), never this component's root:
    // CSS Grid distributes only direct children, so the heading and the Apply and Reset row stay
    // full width in the outer flex column. Unset renders one column.
    columns?: number | Record<string, number>;
    // Header is the default, as in v5, so the wire carries only "footer".
    resetPosition?: string;
    // Placed in one of the table's regions: the controls and a full-height Apply in one wrapping
    // row, each label visually hidden and named by the empty option instead, with no heading or
    // reset, which the chips row and the layout's own form already offer.
    inline?: boolean;
}>();

const resetInFooter = computed(() => props.resetPosition === "footer");

// A filter's cell in the controls' grid. The server sends a span only when it differs from
// the type's default: one cell, or the whole row for a query builder, as in v5.
function filterSpanClasses(filter: TableFilterState): string[] {
    const start = filter.columnStart !== undefined ? columnStartClasses(filter.columnStart) : [];

    if (filter.columnSpan !== undefined) {
        return [...columnSpanClasses(filter.columnSpan), ...start];
    }

    return [...(filter.type === "query-builder" ? ["col-span-full"] : []), ...start];
}
const showsReset = computed(() => props.appliedFilterCount > 0);

// v5's filtersFormSchema(): the author's layout tree, which names each filter by a slot node. A
// placement in a table region (inline) never takes it, since that draws a filter or two on their own.
const injectedSchema = inject(filtersFormSchemaKey, undefined);
const formSchema = computed(() => (props.inline ? undefined : injectedSchema?.value));

// A grid item's span and start belong to the wrapper the grid draws around each child, which reads
// them off the raw node, so each slot node takes its filter's own before the tree is drawn.
function withFilterCells(nodes: OrielNode[]): OrielNode[] {
    return nodes.map((node) => {
        if (node.type === "table-filter-slot") {
            const filter = props.filters.find((candidate) => candidate.name === node.props?.name);

            return filter === undefined ? node : { ...node, props: { ...node.props, columnSpan: filter.columnSpan, columnStart: filter.columnStart } };
        }

        return node.children === undefined ? node : { ...node, children: withFilterCells(node.children) };
    });
}

const schemaNodes = computed(() => (formSchema.value === undefined ? undefined : withFilterCells(formSchema.value)));

// The one cell a filter draws, defined once below and reused by the flat grid and by every slot node
// of the author's tree, which render inside this component's reactive scope through it.
const [DefineCell, ReuseCell] = createReusableTemplate<{ filter: TableFilterState }>();

provide(filterSlotKey, { cell: ReuseCell, filters: computed(() => props.filters) });

// The sentinel for a filter's "Any" option: the vendored select forbids an empty item value, so
// this stands in for no selection and maps back to clearing the filter.
const ANY_VALUE = "__any";

function fieldsFor(name: string): FilterFields {
    return props.pending[name] ?? {};
}

function scalarField(name: string, field: string): string | null {
    const value = fieldsFor(name)[field];

    return typeof value === "string" ? value : null;
}

function listField(name: string, field: string): string[] {
    const value = fieldsFor(name)[field];

    // Members are narrowed rather than asserted: a field's value can be a rule tree, and these
    // built-in controls read scalar fields only, so a tree here is a type mismatch and "no
    // members" is the reading that cannot paint a wrong one.
    return Array.isArray(value) ? value.filter((member): member is string => typeof member === "string") : [];
}

// The base filter's field is `isActive`, v5's, written as the '1' activation token or dropped,
// never a boolean on the wire.
function isBaseChecked(name: string): boolean {
    return scalarField(name, "isActive") === "1";
}

function onBaseFilter(name: string, checked: boolean): void {
    props.setPending(name, { isActive: checked ? "1" : null });
}

// Shared by the ternary and the single, non-searchable select: both read and write the `value`
// field.
function onSelectFilter(name: string, value: unknown): void {
    const selected = String(value);

    props.setPending(name, { value: selected === ANY_VALUE ? null : selected });
}

// A multiple() select's members travel as a real array under `values`, never a joined string.
function onMemberToggle(name: string, member: string, checked: boolean): void {
    const members = listField(name, "values").filter((candidate) => candidate !== member);

    if (checked) {
        members.push(member);
    }

    props.setPending(name, { values: members.length > 0 ? members : null });
}

// The searchable combobox's pending shape mirrors filter.multiple: a single filter uses the scalar
// `value` field, a multiple one the array `values` field. OrielTableFilterSearchable knows only
// one value or many, so the field name is resolved here.
function searchablePending(filter: TableFilterState): string | string[] | null {
    return filter.multiple ? listField(filter.name, "values") : scalarField(filter.name, "value");
}

function setSearchablePending(filter: TableFilterState, value: string | string[] | null): void {
    if (filter.multiple) {
        props.setPending(filter.name, { values: Array.isArray(value) && value.length > 0 ? value : null });

        return;
    }

    props.setPending(filter.name, { value: typeof value === "string" && value !== "" ? value : null });
}
</script>

<template>
    <div :class="props.inline ? 'flex flex-wrap items-end gap-2' : 'flex flex-col gap-3'" data-oriel-table-filters :data-inline="props.inline ? '' : undefined">
        <!--
          As in v5: the heading, and the reset beside it unless the table moved it to the
          footer. The row exists without a heading too, since most placements pass none.
        -->
        <div
            v-if="!props.inline && (props.heading || (!resetInFooter && showsReset))"
            class="flex items-center justify-between gap-2"
            data-slot="table-filters-header"
        >
            <span v-if="props.heading" class="text-sm font-semibold">{{ props.heading }}</span>
            <Button
                v-if="!resetInFooter && showsReset"
                variant="ghost"
                size="sm"
                class="ms-auto"
                data-slot="table-filters-reset"
                @click="props.onReset"
            >
                {{ props.tr('filtersReset', 'Reset filters') }}
            </Button>
        </div>

        <!--
          The controls' own grid: only this wrapper's direct children are the per-filter divs, so
          gridColumnsClasses puts one filter per cell, and the heading and Apply and Reset row
          stay full width outside it.
        -->
        <DefineCell v-slot="{ filter }">
        <div
            class="flex flex-col gap-1.5"
            :class="props.inline ? 'min-w-40' : formSchema === undefined ? filterSpanClasses(filter) : undefined"
            :data-slot="`table-filter-${filter.name}`"
        >
            <!--
              A filter carrying its own schema replaces the built-in control; its type stays
              whatever the server sent (a schema-bearing Filter is still 'base'), so this branches
              on the schema before the type switch.
            -->
            <div v-if="(filter.schema ?? []).length > 0" role="group" :aria-label="filter.label">
                <OrielTableFilterSchema
                    :filter="filter"
                    :fields="fieldsFor(filter.name)"
                    :set-fields="(fields: FilterFields) => props.setPending(filter.name, fields)"
                />
            </div>

            <label
                v-else-if="filter.type === 'base'"
                class="flex items-center gap-2 text-sm font-medium"
            >
                <Switch
                    v-if="filter.toggle"
                    :model-value="isBaseChecked(filter.name)"
                    :aria-label="filter.label"
                    data-slot="table-filter-toggle"
                    @update:model-value="(checked: boolean) => onBaseFilter(filter.name, checked)"
                />
                <Checkbox
                    v-else
                    :model-value="isBaseChecked(filter.name)"
                    :aria-label="filter.label"
                    data-slot="table-filter-checkbox"
                    @update:model-value="(checked) => onBaseFilter(filter.name, checked === true)"
                />
                <span>{{ filter.label }}</span>
            </label>

            <template v-else-if="filter.type === 'ternary'">
                <label class="text-sm font-medium" :class="{ 'sr-only': props.inline }">{{ filter.label }}</label>
                <Select
                    :model-value="scalarField(filter.name, 'value') ?? ANY_VALUE"
                    @update:model-value="(value) => onSelectFilter(filter.name, value)"
                >
                    <SelectTrigger class="w-full" :aria-label="filter.label">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem :value="ANY_VALUE">{{ props.inline ? filter.label : filter.placeholder ?? props.tr('filterAny', 'Any') }}</SelectItem>
                        <SelectItem value="1">{{ filter.trueLabel ?? 'Yes' }}</SelectItem>
                        <SelectItem value="0">{{ filter.falseLabel ?? 'No' }}</SelectItem>
                    </SelectContent>
                </Select>
            </template>

            <!--
              A searchable() select: the popover combobox, a filter input over the option list,
              client side over the wire options or async through optionsUrl. The value and values
              split happens in the boundary functions above.
            -->
            <OrielTableFilterSearchable
                v-else-if="filter.searchable"
                :filter="filter"
                :pending="searchablePending(filter)"
                :set-pending="(value) => setSearchablePending(filter, value)"
                :search-prompt="props.tr('filterSearchPrompt', 'Start typing to search…')"
                :loading-label="props.tr('filterLoading', 'Loading…')"
                :no-results-label="props.tr('filterNoResults', 'No results found')"
                :no-options-label="props.tr('filterNoOptions', 'No options')"
            />

            <template v-else-if="filter.multiple">
                <span class="text-sm font-medium" :class="{ 'sr-only': props.inline }">{{ filter.label }}</span>
                <div class="flex flex-col gap-1.5" role="group" :aria-label="filter.label">
                    <label
                        v-for="option in filter.options ?? []"
                        :key="option.value"
                        class="flex items-center gap-2 text-sm"
                    >
                        <Checkbox
                            :model-value="listField(filter.name, 'values').includes(option.value)"
                            data-slot="table-filter-member"
                            @update:model-value="(checked) => onMemberToggle(filter.name, option.value, checked === true)"
                        />
                        <span>{{ option.label }}</span>
                    </label>
                </div>
            </template>

            <template v-else>
                <label class="text-sm font-medium" :class="{ 'sr-only': props.inline }">{{ filter.label }}</label>
                <Select
                    :model-value="scalarField(filter.name, 'value') ?? ANY_VALUE"
                    @update:model-value="(value) => onSelectFilter(filter.name, value)"
                >
                    <SelectTrigger class="w-full" :aria-label="filter.label">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem :value="ANY_VALUE">{{ props.inline ? filter.label : props.tr('filterAny', 'Any') }}</SelectItem>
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
        </DefineCell>
        <div v-if="schemaNodes === undefined" :class="props.inline ? 'flex flex-wrap items-end gap-2' : ['grid gap-3', ...gridColumnsClasses(props.columns, 1)]" data-oriel-table-filters-grid>
        <ReuseCell v-for="filter in props.filters" :key="filter.name" :filter="filter" />
        </div>
        <OrielGridContext v-else :nodes="schemaNodes" :columns="props.columns" :default-columns="1" data-oriel-table-filters-grid />

        <div v-if="!props.liveFilters || (!props.inline && resetInFooter && showsReset)" class="flex items-center gap-2" data-slot="table-filters-footer">
            <Button
                v-if="!props.liveFilters"
                :size="props.inline ? 'default' : 'sm'"
                data-slot="table-filters-apply"
                @click="props.onApply"
            >
                {{ props.tr('filtersApply', 'Apply') }}
            </Button>
            <Button
                v-if="!props.inline && resetInFooter && showsReset"
                variant="ghost"
                size="sm"
                data-slot="table-filters-reset"
                @click="props.onReset"
            >
                {{ props.tr('filtersReset', 'Reset filters') }}
            </Button>
        </div>
    </div>
</template>
