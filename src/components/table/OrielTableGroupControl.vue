<script setup lang="ts">
import { computed } from "vue";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TableGroupOption, TableGroupState } from "@/composables/orielTableState";
import type { TableTr } from "@/lib/tableTranslations";

/**
 * The grouping selector (ADR-0058 D4).
 *
 * PLACEMENT IS A DELIBERATE DIVERGENCE, and it is v5's own second variant rather
 * than an invention. v5 renders these two controls inside a dropdown behind an
 * icon-button trigger by default, and renders the identical pair INLINE when
 * `groupingSettingsInDropdownOnDesktop()` is off. Oriel ships one placement, the
 * inline one, for two reasons: it is the shape `OrielTableSortControl` already
 * established for exactly this question (a "by" select beside a direction
 * select), and putting a listbox inside a menu nests two portalled overlays with
 * their own focus models for no behaviour anyone asked for.
 *
 * Both selects write the ONE URL group parameter through the table's own
 * setGroup(), so a grouping chosen here is bookmarkable, survives a reload, and
 * is whitelisted server side against the declared ids exactly as a sort is
 * whitelisted against sortable columns.
 */
const props = defineProps<{
    options: TableGroupOption[];
    group?: TableGroupState;
    directionHidden?: boolean;
    setGroup: (key: string | undefined, direction: "asc" | "desc") => void;
    tr: TableTr;
}>();

const byLabel = computed(() => props.tr("groupBy", "Group by"));
const noneLabel = computed(() => props.tr("groupNone", "No grouping"));
const directionLabel = computed(() => props.tr("sortDirection", "Direction"));

// The same sentinel the sort control uses, and for the same reka reason: a
// SelectItem with an empty string value is unselectable. It never reaches the
// URL, because it maps back to undefined here.
const NONE = "__none__";

const activeKey = computed(() => props.group?.key ?? NONE);
const activeDirection = computed<"asc" | "desc">(() => (props.group?.direction === "desc" ? "desc" : "asc"));

function onGroup(value: unknown): void {
    const key = String(value);

    props.setGroup(key === NONE ? undefined : key, activeDirection.value);
}

function onDirection(value: unknown): void {
    if (props.group === undefined) {
        return;
    }

    props.setGroup(props.group.key, String(value) === "desc" ? "desc" : "asc");
}
</script>

<template>
    <div class="flex flex-wrap items-center gap-2" data-slot="table-group-control">
        <label class="flex items-center gap-2 text-sm text-muted-foreground">
            <span class="sr-only sm:not-sr-only">{{ byLabel }}</span>
            <Select :model-value="activeKey" @update:model-value="onGroup">
                <SelectTrigger class="h-8 min-w-0" :aria-label="byLabel" data-slot="table-group-key">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem :value="NONE">{{ noneLabel }}</SelectItem>
                    <SelectItem v-for="option in options" :key="option.value" :value="option.value">
                        {{ option.label }}
                    </SelectItem>
                </SelectContent>
            </Select>
        </label>

        <!--
          The direction select appears only once a group is chosen, matching both
          v5's x-show="group" and the sort control beside it: a direction with
          nothing to order is a control that cannot do anything, and hiding it
          beats disabling it because there is no state to explain.
        -->
        <label
            v-if="group !== undefined && directionHidden !== true"
            class="flex items-center gap-2 text-sm text-muted-foreground"
        >
            <span class="sr-only">{{ directionLabel }}</span>
            <Select :model-value="activeDirection" @update:model-value="onDirection">
                <SelectTrigger class="h-8 min-w-0" :aria-label="directionLabel" data-slot="table-group-direction">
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
