<script setup lang="ts">
import { ChevronDown, ChevronUp } from "@lucide/vue";
import { computed } from "vue";
import { Checkbox } from "@/components/ui/checkbox";
import { TableCell, TableRow } from "@/components/ui/table";
import { useStacked } from "@/composables/orielStacked";
import type { TableGroupDescriptor } from "@/composables/orielTableState";
import type { TableTr } from "@/lib/tableTranslations";

/**
 * One group's header row.
 *
 * A real `<tr>` between the runs it separates, v5's construct and the only one that keeps the
 * table's row and cell semantics. The title is a heading one level below the table's heading (`<h2>`, or `<h3>` inside a modal), so a
 * screen-reader user can navigate groups by heading, as v5 does.
 *
 * The collapse affordance is a button and only a button. v5 also hangs `x-on:click` on the
 * wrapping `<div>` as a larger mouse target with no role, tabindex or key handler; reproducing it
 * would add a worse control beside a correct one. The button is 28 by 28, past WCAG 2.5.8's 24,
 * with an interpolated accessible name and a live aria-expanded.
 *
 * A collapsed run is removed from the DOM by the parent's `v-if` rather than hidden with `display:
 * none` as v5 does. Both leave the accessibility tree; removal also stops a collapsed row's
 * controls holding stale state.
 */
const props = defineProps<{
    descriptor: TableGroupDescriptor;
    /** v5's second level heading: one below the table's heading, or the table's own level without one. */
    headingTag: string;
    colspan: number;
    hasLeadingCell: boolean;
    // A group header's cells mirror the body row's, so a moved actions cell moves this spacer too;
    // the parent already shortened `colspan` by however many precede the heading.
    actionsBeforeCells: boolean;
    actionsBeforeColumns: boolean;
    collapsible: boolean;
    collapsed: boolean;
    selectState: boolean | "indeterminate" | null;
    /**
     * The selection cap, reached by this group's click: the checkbox is disabled and says why, as
     * the page and row checkboxes do, where v5 only disables it.
     */
    selectRefusedLabel?: string;
    tr: TableTr;
    onToggle: (key: string) => void;
    onSelect: (key: string) => void;
}>();

// Stacked, the header is a flex row of the group checkbox and the title: its cells no longer sit
// under the columns they once spanned.
const stacked = useStacked();

// The title the reader sees. A run carried over from the previous page says so, where v5 re-emits
// an identical header and leaves a continued group indistinguishable from one starting here.
const title = computed(() =>
    props.descriptor.continued === true
        ? props.tr("groupContinued", ":title (continued)").replace(":title", props.descriptor.title)
        : props.descriptor.title,
);

// Interpolated with the group's title, since a page whose every toggle announces "Toggle" is
// unusable.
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
        :class="stacked ? 'flex items-center gap-2 px-4' : undefined"
    >
        <!--
          The leading cell mirrors the body rows', so every column lines up under its heading. It
          holds the group checkbox when the table has a selection, and stays empty otherwise.
        -->
        <TableCell v-if="actionsBeforeCells && !stacked" class="w-0" />
        <TableCell v-if="hasLeadingCell" :class="stacked ? 'p-0' : 'w-10'">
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
        <TableCell v-if="actionsBeforeColumns && !stacked" class="w-0" />
        <TableCell :colspan="colspan" :class="stacked ? 'min-w-0 flex-1 px-0' : undefined">
            <div class="flex items-center gap-3">
                <div class="flex min-w-0 flex-col gap-0.5">
                    <component :is="headingTag" data-slot="table-group-heading" class="truncate text-sm font-medium text-foreground">
                        {{ title }}
                    </component>
                    <p
                        v-if="descriptor.description !== undefined"
                        data-slot="table-group-description"
                        class="truncate text-xs text-muted-foreground"
                    >
                        {{ descriptor.description }}
                    </p>
                </div>
                <!--
                  Beside the title, never pushed to the far end: the header spans every column,
                  and in a wide, horizontally scrolling table an `ml-auto` would put the only fold
                  control off the viewport's right edge. v5 places it the same way, as the next
                  child in a plain flex row.
                -->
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
