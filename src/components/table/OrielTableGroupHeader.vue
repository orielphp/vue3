<script setup lang="ts">
import { ChevronDown, ChevronUp } from "@lucide/vue";
import { computed } from "vue";
import { Checkbox } from "@/components/ui/checkbox";
import { TableCell, TableRow } from "@/components/ui/table";
import type { TableGroupDescriptor } from "@/composables/orielTableState";
import type { TableTr } from "@/lib/tableTranslations";

/**
 * One group's header row (ADR-0058 D1).
 *
 * IT IS A REAL ROW INSIDE THE BODY, not a floating band: a `<tr>` between the
 * runs it separates, which is v5's own construct and the only one that keeps the
 * table's row/cell semantics intact. The title is a HEADING element, one level
 * below the table's own `<h3>` (ADR-0044), so a screen-reader user can navigate
 * the groups by heading rather than discovering them by reading every row. That
 * is the point of the standing requirement that grouping reaches more than
 * sighted readers, and v5 does the same with its own second-level heading tag.
 *
 * THE COLLAPSE AFFORDANCE IS A BUTTON AND ONLY A BUTTON. v5 additionally hangs
 * `x-on:click` on the wrapping `<div>` as a larger mouse target, and that div has
 * no role, no tabindex and no key handler, so it is a click target that exists
 * for pointers alone. Reproducing it would add a second, worse control beside a
 * correct one; the button here is 28x28, comfortably past the 24x24 SC 2.5.8
 * asks for, and carries both an interpolated accessible name and a live
 * aria-expanded.
 *
 * A COLLAPSED RUN IS REMOVED FROM THE DOM by the parent's `v-if`, rather than
 * hidden with `display: none` as v5's `.fi-collapsed` does. Both leave the
 * accessibility tree; removing it also stops a collapsed row's controls from
 * holding stale state.
 */
const props = defineProps<{
    descriptor: TableGroupDescriptor;
    colspan: number;
    hasLeadingCell: boolean;
    // ADR-0071's RecordActionsPosition. A group header's cells mirror the body
    // row's, so a moved actions cell moves this spacer too; the parent already
    // shortened `colspan` by however many of these precede the heading.
    actionsBeforeCells: boolean;
    actionsBeforeColumns: boolean;
    collapsible: boolean;
    collapsed: boolean;
    selectState: boolean | "indeterminate" | null;
    /**
     * ADR-0071's cap, reached by this group's click (ADR-0098): the checkbox is
     * disabled and says why, as the page and row checkboxes do, where v5 only
     * disables it.
     */
    selectRefusedLabel?: string;
    tr: TableTr;
    onToggle: (key: string) => void;
    onSelect: (key: string) => void;
}>();

// The title the reader sees. A run carried over from the previous page says so,
// because v5 re-emits an identical header and leaves a continued group
// indistinguishable from one that starts here (ADR-0058 D2).
const title = computed(() =>
    props.descriptor.continued === true
        ? props.tr("groupContinued", ":title (continued)").replace(":title", props.descriptor.title)
        : props.descriptor.title,
);

// Interpolated with the group's own title, because a page whose every toggle
// announces "Toggle" is unusable — the same reasoning the clipboard chrome and
// the reorder handles already record.
const toggleLabel = computed(() => props.tr("groupCollapse", "Toggle :title").replace(":title", title.value));
const selectLabel = computed(() =>
    props.tr("groupSelect", "Select all in :title").replace(":title", props.descriptor.title),
);
</script>

<template>
    <TableRow
        data-slot="table-group-header"
        :data-oriel-group-key="descriptor.key"
        :data-oriel-group-continued="descriptor.continued === true ? '' : undefined"
        class="bg-muted/50 hover:bg-muted/50"
    >
        <!-- The leading cell mirrors the body rows' own, so every column below
        still lines up under its heading. It holds the page-scoped group
        checkbox when the table has a selection, and stays empty otherwise. -->
        <TableCell v-if="actionsBeforeCells" class="w-0" />
        <TableCell v-if="hasLeadingCell" class="w-10">
            <Checkbox
                v-if="selectState !== null"
                :model-value="selectState"
                :aria-label="selectRefusedLabel ?? selectLabel"
                :title="selectRefusedLabel"
                :disabled="selectRefusedLabel !== undefined"
                data-slot="table-group-select"
                @update:model-value="onSelect(descriptor.key)"
            />
        </TableCell>
        <TableCell v-if="actionsBeforeColumns" class="w-0" />
        <TableCell :colspan="colspan">
            <div class="flex items-center gap-3">
                <div class="flex min-w-0 flex-col gap-0.5">
                    <h4 data-slot="table-group-heading" class="truncate text-sm font-medium text-foreground">
                        {{ title }}
                    </h4>
                    <p
                        v-if="descriptor.description !== undefined"
                        data-slot="table-group-description"
                        class="truncate text-xs text-muted-foreground"
                    >
                        {{ descriptor.description }}
                    </p>
                </div>
                <!-- BESIDE the title, never pushed to the far end of the cell.
                The header spans every column, and a wide table scrolls
                horizontally, so an `ml-auto` here put the only fold control off
                the right edge of the viewport: present, focusable, and invisible
                until the reader scrolled sideways looking for something they had
                no reason to think was there. Found in the rule 3 visual pass, not
                by a test, since presence and axe both pass on it. v5 places it
                the same way, its header being a plain flex row with the button
                as the next child rather than a pushed one. -->
                <button
                    v-if="collapsible"
                    type="button"
                    data-slot="table-group-toggle"
                    class="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    :aria-label="toggleLabel"
                    :aria-expanded="!collapsed"
                    @click="onToggle(descriptor.key)"
                >
                    <ChevronDown v-if="collapsed" class="size-4" />
                    <ChevronUp v-else class="size-4" />
                </button>
            </div>
        </TableCell>
    </TableRow>
</template>
