<script setup lang="ts">
import type { OrielNode } from "@/protocol";
import { computed, useSlots } from "vue";
import { gridColumnsClasses } from "@/lib/gridClasses";

// The server already expanded this into one `stack` child node per item
// (ADR-0036); it does no per-item resolution of its own and renders its
// children through the ordinary OrielNodeRenderer recursion via the default
// slot, exactly like OrielStack. The only thing it adds is the optional
// group label, a visual divider between items, and the empty state below.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

/** One heading of the `table()` presentation (ADR-0036 amendment 2026-07-29). */
interface RepeatableTableColumn {
    label: string;
    alignment?: string;
    width?: string;
    wrapHeader?: boolean;
    hiddenHeaderLabel?: boolean;
}

// `contained` defaults to TRUE on the wire, so only `false` is ever sent. Vue
// coerces an ABSENT Boolean prop to false, which would invert that default and
// silently ship the uncontained rendering everywhere, so the wire default is
// restated here rather than inferred from undefined. This is the same trap the
// DatePicker `native` flag, the TagsInput `showSuggestionsWhenEmpty` flag, and
// the Tabs `contained` flag each hit; withDefaults is the standing answer.
const props = withDefaults(
    defineProps<{
    /** The raw wire node, for its extra-content slots (ADR-0081). */
    node?: OrielNode;
        label?: string;
        // Suppresses the group label visually, keeping it as an accessible name,
        // the same v5 semantics OrielEntryFrame carries for a leaf entry.
        hiddenLabel?: boolean;
        // Rendered only when the collection expanded to nothing. Read here rather
        // than in the frame because a repeatable has no frame: it names no scalar
        // value of its own, so its "blank" is the absence of children.
        placeholder?: string;
        // Present exactly when the author called table(). Its presence switches the
        // PRESENTATION and nothing else: the children below are byte-identical to
        // the ones the stacked rendering receives, because the rows are the same
        // expanded item schema either way.
        tableColumns?: RepeatableTableColumn[];
        // ADR-0049: the item track count, absent meaning one.
        grid?: number;
        // ADR-0049: each item as a card. A DELIBERATE BREAKING default change,
        // taken to match Filament v5, whose repeatable entries are contained
        // unless the author opts out.
        contained?: boolean;
        /**
         * ADR-0085. `extraEntryWrapperAttributes()` targets the entry's wrapper,
         * and this adapter draws its own (`data-slot="repeatable-entry"` below)
         * rather than mounting `OrielEntryFrame` — "a repeatable has no frame"
         * per the ADR-0036 note above — so the bag binds here directly instead
         * of forwarding through a frame that does not exist for this type.
         */
        extraEntryWrapperAttributes?: Record<string, unknown>;
    }>(),
    { contained: true },
);

const slots = useSlots();

/**
 * An empty collection emits NO `children` key at all (canonical
 * minimisation), and OrielNodeRenderer only installs a default slot when
 * there is at least one child, so an absent default slot IS the empty state.
 * Nothing about item count has to cross the wire for this to be decidable.
 */
function isEmpty(): boolean {
    return slots.default === undefined;
}

const columns = computed<RepeatableTableColumn[]>(() => props.tableColumns ?? []);
const isTable = computed(() => columns.value.length > 0);

/**
 * The stacked presentation's item container (ADR-0049).
 *
 * The track count is read through the ADR-0028 literal class table rather than
 * a second one of its own, so an out-of-vocabulary count is tolerated exactly
 * the way a Grid's is. It stacks below `sm` and only splits from there, the
 * same breakpoint the table presentation above reflows at: two items side by
 * side on a phone are two unreadable columns.
 *
 * A contained item is a card, and cards carry their own edges, so `divide-y`
 * belongs only to the uncontained single-column case, which is the rendering
 * every repeatable had before this record.
 */
const CARD_ITEM_CLASS = "[&>*]:rounded-xl [&>*]:border [&>*]:bg-card [&>*]:p-4 [&>*]:text-card-foreground";

const itemsClass = computed<string[]>(() => {
    const tracks = props.grid === undefined
        ? ["grid-cols-1"]
        : gridColumnsClasses({ default: 1, sm: props.grid }, 1);

    if (!props.contained) {
        return props.grid === undefined
            ? ["mt-1 flex flex-col gap-4 divide-y divide-border"]
            : ["mt-1 grid gap-4", ...tracks];
    }

    return ["mt-1 grid gap-4", ...tracks, CARD_ITEM_CLASS];
});

/**
 * The column track list, inherited by every item row through a custom property
 * rather than written onto each one, because the rows arrive through a slot and
 * cannot be given an inline style from here. A declared width becomes its own
 * track; everything else shares the remaining space, with `minmax(0, 1fr)`
 * rather than `1fr` so a long unbroken value shrinks instead of forcing the
 * whole row wider than its container.
 *
 * Interpolated Tailwind classes are not generatable by the consumer's scanner
 * (the same reason OrielStack applies its gap inline), so the tracks are a
 * style, and only the fixed literals below are classes.
 */
const gridStyle = computed(() => ({
    "--oriel-repeatable-columns": columns.value
        .map((column) => (column.width !== undefined && column.width !== "" ? column.width : "minmax(0, 1fr)"))
        .join(" "),
}));

/**
 * v5 applies a column's alignment to its HEADING only; a body cell gets no
 * alignment class at all. Oriel agrees, and an author aligning the VALUES does
 * it on the child entry, which already carries alignment() of its own
 * (ADR-0036). Recorded rather than silently narrowed: it is the same split v5
 * has, reached by reading its blade rather than by guessing.
 */
function headingClass(column: RepeatableTableColumn): string[] {
    const classes = [column.wrapHeader === true ? "whitespace-normal" : "whitespace-nowrap"];

    if (column.alignment === "center") {
        classes.push("text-center");
    } else if (column.alignment === "end" || column.alignment === "right") {
        classes.push("text-end");
    }

    return classes;
}
</script>

<template>
    <!-- v-bind after data-slot, the family's one collision rule: the author's
         key wins. See fields/OrielFieldFrame.vue for why it is that way round. -->
    <div data-slot="repeatable-entry" v-bind="extraEntryWrapperAttributes">
        <div
            v-if="label"
            data-slot="repeatable-entry-label"
            :class="hiddenLabel ? 'sr-only' : 'text-sm font-medium text-muted-foreground'"
        >
            {{ label }}
        </div>
        <!-- An empty collection with no placeholder renders nothing at all,
             matching what a blank leaf entry does with no placeholder. The
             headings still arrived on the wire; drawing a headed table over no
             rows would be a worse answer than the entry's own empty state. -->
        <div v-if="isEmpty() && placeholder !== undefined" class="mt-1" data-slot="repeatable-entry-placeholder">
            {{ placeholder }}
        </div>

        <!-- THE TABLE PRESENTATION. Rows below the `sm` breakpoint stay stacked
             label/value blocks and become a real grid above it, which is the
             shape v5 reaches with a container query; a viewport breakpoint is
             the honest simplification, since Oriel's repeatable is not inside a
             resizable panel the way v5's is.

             Every cell KEEPS its own <dt> label, visually hidden once the
             heading row appears. v5 removes it at that width and leans on a
             real <th scope="col">; these rows are divs, so no th could be
             associated with them, and a removed label would leave each cell
             unnamed. The heading row is therefore aria-hidden: it is the
             VISUAL naming, and the cells carry the programmatic one. -->
        <div
            v-else-if="isTable && !isEmpty()"
            data-slot="repeatable-entry-table"
            class="mt-1 overflow-hidden rounded-lg border border-border"
            :style="gridStyle"
        >
            <div
                data-slot="repeatable-entry-table-head"
                class="hidden border-b border-border bg-muted/50 sm:grid sm:[grid-template-columns:var(--oriel-repeatable-columns)]"
                aria-hidden="true"
            >
                <div
                    v-for="(column, index) in columns"
                    :key="index"
                    data-slot="repeatable-entry-table-heading"
                    class="px-3 py-2 text-sm font-semibold text-foreground"
                    :class="headingClass(column)"
                >
                    <span :class="column.hiddenHeaderLabel ? 'sr-only' : undefined">{{ column.label }}</span>
                </div>
            </div>

            <div
                data-slot="repeatable-entry-items"
                class="divide-y divide-border [&>[data-slot=stack]]:gap-2 [&>[data-slot=stack]]:p-3 sm:[&>[data-slot=stack]]:grid sm:[&>[data-slot=stack]]:gap-0 sm:[&>[data-slot=stack]]:p-0 sm:[&>[data-slot=stack]]:[grid-template-columns:var(--oriel-repeatable-columns)] sm:[&_[data-slot=entry-label]]:sr-only sm:[&_[data-slot=entry]]:px-3 sm:[&_[data-slot=entry]]:py-2"
            >
                <slot />
            </div>
        </div>

        <!-- Uncontained and ungridded, divide-y borders fall only BETWEEN items
             (never before the first or after the last), so no first-child
             exception is needed here. -->
        <div
            v-else-if="!isEmpty()"
            :class="itemsClass"
            data-slot="repeatable-entry-items"
        >
            <slot />
        </div>
    </div>
</template>
