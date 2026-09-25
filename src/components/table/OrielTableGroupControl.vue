<script setup lang="ts">
import { computed } from "vue";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TableGroupOption, TableGroupState } from "@/composables/orielTableState";
import type { TableTr } from "@/lib/tableTranslations";

/**
 * The grouping selector. Oriel ships one placement, inline, which is v5's second variant (v5
 * defaults to a dropdown behind an icon button, and renders this same pair inline when
 * `groupingSettingsInDropdownOnDesktop()` is off). Inline matches `OrielTableSortControl`'s "by"
 * and direction selects, and a listbox inside a menu would nest two portalled overlays with their
 * own focus models.
 *
 * Both selects write the one URL group parameter through the table's setGroup(), so a grouping is
 * bookmarkable, survives a reload, and is whitelisted server side against the declared ids as a
 * sort is against sortable columns.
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

// The sort control's sentinel, for the same reason: a reka SelectItem with an empty string value
// is unselectable. It maps back to undefined, so it never reaches the URL.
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
          The direction select appears only once a group is chosen, as v5's x-show="group" and the
          sort control do: a direction with nothing to order does nothing, and hiding beats
          disabling since there is no state to explain.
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
