<script setup lang="ts">
import { X } from "@lucide/vue";
import { computed } from "vue";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { filterFields, isFilterActive, type FilterFields, type FilterFieldValue, type TableFilterState } from "@/composables/orielTableState";
import { summariseNode, type WireConstraint, type WireNode } from "@/lib/ruleTree";
import type { TableTr } from "@/lib/tableTranslations";

// The filter wire state and the composable mutators the chip row drives, plus
// the parent's string resolver. setFilter now takes a field map (ADR-0051
// D1/D4a, BREAKING), replacing the single string|null value.
const props = defineProps<{
    filters: TableFilterState[];
    setFilter: (name: string, fields: FilterFields) => void;
    clearFilters: () => void;
    tr: TableTr;
}>();

/**
 * The scalar members of a list field. A filter's value can hold a rule tree
 * since ADR-0054, and a `multiple()` select's `values` never is one, so the
 * members are narrowed rather than asserted: a tree arriving under `values`
 * would be a filter-type mismatch, and reading it as no members is the only
 * reading that cannot paint a chip labelled with an object.
 */
function stringMembers(value: FilterFieldValue | undefined): string[] {
    return Array.isArray(value) ? value.filter((member): member is string => typeof member === "string") : [];
}

/**
 * A query-builder filter's applied tree, and the vocabulary that reads it.
 *
 * Both come off the filter's own wire object: the tree is the `rules` field of
 * its value, and the constraints ride in the rule builder's node, which the
 * server puts in the same `schema` key a schema filter uses so the renderer has
 * one path rather than two (`Filters\QueryBuilder::toArray()`).
 */
function ruleTreeOf(filter: TableFilterState): WireNode[] {
    const rules = filter.value?.rules;

    return Array.isArray(rules) ? rules.filter((node): node is WireNode => typeof node === "object" && node !== null) : [];
}

function ruleBuilderProps(filter: TableFilterState): Record<string, unknown> {
    return filter.schema?.[0]?.props ?? {};
}

function constraintsOf(filter: TableFilterState): WireConstraint[] {
    const constraints = ruleBuilderProps(filter).constraints;

    return Array.isArray(constraints) ? (constraints as WireConstraint[]) : [];
}

/**
 * The tree's own localized conjunctions, read off the rule builder's
 * translations rather than off the table's: they are the SAME strings the tree
 * paints between its rows, and a chip that said "and" while the rows above it
 * said something else would be describing a different query than the one on
 * screen.
 */
function conjunction(filter: TableFilterState, key: "and" | "or", fallback: string): string {
    const translations = ruleBuilderProps(filter).translations;
    const word = (translations as Record<string, unknown> | undefined)?.[key];

    return typeof word === "string" ? word : fallback;
}

interface FilterChip {
    key: string;
    name: string;
    label: string;
    // Absent for a base filter, whose chip is the label alone.
    optionLabel?: string;
    // Set for one value of a multiple() filter: removing narrows to the rest.
    member?: string;
    // Set for one TOP-LEVEL node of a query builder's tree (ADR-0054 D3):
    // removing splices that node and leaves its siblings applied.
    treeIndex?: number;
}

// One chip per active filter, labelled "{Filter label}: {Option label}" from
// the filter's field map (ADR-0051 D1/D4a). A multiple() filter renders one
// chip per selected `values` member with per-value removal, a recorded
// divergence from Filament's combined indicator (ADR-0030 D4); a ternary
// resolves its `value` field through its own true/false labels; a base
// filter's chip is its label alone. A filter carrying its own `schema` has no
// option vocabulary to look a label up in, so its chip reads the filter's
// label followed by its non-empty field values, joined readably.
const activeFilterChips = computed<FilterChip[]>(() =>
    props.filters.filter(isFilterActive).flatMap((filter): FilterChip[] => {
        const fields = filterFields(filter);

        if (filter.multiple === true) {
            const values = fields.values;
            const members = stringMembers(values);

            return members.map((member) => ({
                key: `${filter.name}:${member}`,
                name: filter.name,
                label: filter.label,
                optionLabel: optionLabelFor(filter, member),
                member,
            }));
        }

        if (filter.type === "base") {
            return [{ key: filter.name, name: filter.name, label: filter.label }];
        }

        if (filter.type === "ternary") {
            const optionLabel = fields.value === "1" ? (filter.trueLabel ?? "Yes") : (filter.falseLabel ?? "No");

            return [{ key: filter.name, name: filter.name, label: filter.label, optionLabel }];
        }

        // ADR-0054 D3 (2026-08-08). A query builder's chip is built here from
        // the tree and the vocabulary beside it, because the client already
        // holds both: the tree is the filter's value, and every label, operator
        // label, inverse label and option rides in the rule builder's own node
        // under `filter.schema`. The server has no summary to send and no
        // reason to compute one — its `summaryFor()` was deleted as dead code
        // in this same session — and per-rule removal is therefore a local
        // splice rather than a round trip, which is the mechanism ADR-0054
        // reasoned toward from the other side.
        //
        // ONE CHIP PER TOP-LEVEL NODE, matching v5's own granularity exactly
        // (`HasIndicators::getIndicators()` keys by rule, and
        // `removeTableFilter()` unsets that key): a leaf inside an OR group is
        // summarised into its group's chip and removed by editing the tree, not
        // by a chip of its own.
        if (filter.type === "query-builder") {
            const tree = ruleTreeOf(filter);
            const constraints = constraintsOf(filter);

            return tree.map((node, index) => ({
                key: `${filter.name}:${index}`,
                name: filter.name,
                label: filter.label,
                optionLabel: summariseNode(node, constraints, conjunction(filter, "and", "and"), conjunction(filter, "or", "or")),
                treeIndex: index,
            }));
        }

        if (filter.schema !== undefined) {
            const parts = Object.values(fields).filter(
                (value): value is string => typeof value === "string" && value !== "",
            );

            return [{
                key: filter.name,
                name: filter.name,
                label: filter.label,
                optionLabel: parts.length > 0 ? parts.join(", ") : undefined,
            }];
        }

        const value = typeof fields.value === "string" ? fields.value : "";

        return [{
            key: filter.name,
            name: filter.name,
            label: filter.label,
            optionLabel: optionLabelFor(filter, value),
        }];
    }),
);

/**
 * One applied value's label, read off the filter's own options and then off
 * `selectedOptions` (ADR-0061 V5). A LAZY filter's options never rode the node,
 * so the second source is the only one that can name the applied value; without
 * it a chip reads its raw key ("Team: 4" rather than "Team: Platform"), which is
 * the field's ADR-0031 D5 guarantee reaching the filter. Falls back to the raw
 * value, as it always did, when neither source holds it.
 */
function optionLabelFor(filter: TableFilterState, value: string): string {
    const declared = (filter.options ?? []).find((option) => String(option.value) === value)?.label;

    if (declared !== undefined) {
        return declared;
    }

    return (filter.selectedOptions ?? []).find((option) => String(option.value) === value)?.label ?? value;
}

function chipText(chip: FilterChip): string {
    return chip.optionLabel === undefined ? chip.label : `${chip.label}: ${chip.optionLabel}`;
}

// Removing a multiple() chip narrows the filter to its remaining `values`
// members; any other chip clears its whole filter, an empty field map
// (ADR-0051 D1/D4a). Both return to page 1 through setFilter, and both apply
// immediately even under deferred filters: a chip removal is one complete
// intent (ADR-0030 D5). An empty `values` array is itself inactive
// (fieldsAreActive), so narrowing to zero members clears the filter exactly
// as it always did, with no separate null case to write here.
function removeChip(chip: FilterChip): void {
    // ADR-0054 D3: drop that one top-level node and re-apply the rest. The
    // remaining tree is written back whole, which is the same shape the rule
    // builder itself publishes, so the URL after a chip removal is byte-for-byte
    // the URL the reader would have got by deleting that row and pressing Apply.
    if (chip.treeIndex !== undefined) {
        const filter = props.filters.find((candidate) => candidate.name === chip.name);
        const remaining = (filter === undefined ? [] : ruleTreeOf(filter)).filter((_, index) => index !== chip.treeIndex);

        props.setFilter(chip.name, { rules: remaining });

        return;
    }

    if (chip.member === undefined) {
        props.setFilter(chip.name, {});

        return;
    }

    const filter = props.filters.find((candidate) => candidate.name === chip.name);
    const values = filter !== undefined ? filterFields(filter).values : undefined;
    const remaining = stringMembers(values).filter((member) => member !== chip.member);

    props.setFilter(chip.name, { values: remaining });
}

// The accessible label for a chip's remove control, interpolating the localized
// "Remove :label filter" template with the chip's text.
function removeFilterAria(chip: FilterChip): string {
    return props.tr("removeFilter", "Remove :label filter").replace(":label", chipText(chip));
}
</script>

<template>
    <div
        v-if="activeFilterChips.length > 0"
        class="flex flex-wrap items-center gap-2 pb-4"
        data-slot="table-active-filters"
    >
        <Badge
            v-for="chip in activeFilterChips"
            :key="chip.key"
            variant="secondary"
            class="gap-1 pr-1"
            data-slot="table-filter-chip"
            :data-filter-chip="chip.key"
        >
            <span>{{ chipText(chip) }}</span>
            <button
                type="button"
                class="ml-0.5 inline-flex size-4 items-center justify-center rounded-full hover:bg-muted-foreground/20"
                :aria-label="removeFilterAria(chip)"
                data-slot="table-filter-chip-remove"
                @click="removeChip(chip)"
            >
                <X class="size-3" />
            </button>
        </Badge>
        <Button
            variant="ghost"
            size="sm"
            data-slot="table-clear-filters"
            @click="props.clearFilters"
        >
            {{ props.tr('clearFilters', 'Clear filters') }}
        </Button>
    </div>
</template>
