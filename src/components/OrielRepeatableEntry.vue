<script setup lang="ts">
import type { OrielNode } from "@/protocol";
import { computed, useId, useSlots } from "vue";
import { BESIDE_ENTRY, BESIDE_VALUE } from "@/lib/entryDisplay";
import { gridColumnsClasses } from "@/lib/gridClasses";

// The server already expanded this into one `stack` child per item, so it does no per-item
// resolution and renders its children through the default slot, like OrielStack. It adds only the
// optional group label, a divider between items, and the empty state.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

/** One heading of the `table()` presentation. */
interface RepeatableTableColumn {
    label: string;
    alignment?: string;
    width?: string;
    wrapHeader?: boolean;
    hiddenHeaderLabel?: boolean;
}

// `contained` defaults to true, so only `false` is sent. Vue coerces an absent boolean prop to
// false, which would invert the default, so withDefaults restates it.
const props = withDefaults(
    defineProps<{
    /** The raw wire node, for its extra-content slots. */
    node?: OrielNode;
        label?: string;
        // Hides the group label visually, keeping it as the accessible name, as OrielEntryFrame
        // does for a leaf entry.
        hiddenLabel?: boolean;
        // The server's resolved `inlineLabel` cascade: the label takes the one third column and
        // the items the two thirds beside it from `sm` up, stacked below, through the geometry
        // constants OrielEntryFrame draws with.
        inlineLabel?: boolean;
        // Rendered only when the collection expanded to nothing. Read here because a repeatable
        // has no frame: it has no scalar value, so its blank is the absence of children.
        placeholder?: string;
        // Present exactly when the author called table(), switching the presentation and nothing
        // else: the children are identical to the stacked rendering's.
        tableColumns?: RepeatableTableColumn[];
        // The item track count; absent means one.
        grid?: number;
        // Each item as a card, contained by default as in v5.
        contained?: boolean;
        /**
         * This adapter draws its own wrapper (`data-slot="repeatable-entry"`) rather than mounting
         * `OrielEntryFrame`, so the bag binds here directly.
         */
        extraEntryWrapperAttributes?: Record<string, unknown>;
        /**
         * The base `extraAttributes()`: v5's bag on the container that holds the items, which here is
         * the table presentation's container, the items list or the empty placeholder.
         */
        extraAttributes?: Record<string, unknown>;
    }>(),
    { contained: true },
);

const slots = useSlots();

const labelId = useId();


/**
 * An empty collection emits no `children` key, and OrielNodeRenderer installs a default slot only
 * for at least one child, so an absent default slot is the empty state.
 */
function isEmpty(): boolean {
    return slots.default === undefined;
}

const columns = computed<RepeatableTableColumn[]>(() => props.tableColumns ?? []);
const isTable = computed(() => columns.value.length > 0);

/**
 * The stacked presentation's item container. The track count reads through the grid's literal
 * class table, so an out-of-vocabulary count is tolerated as a Grid's is. It stacks below `sm`,
 * the breakpoint the table presentation reflows at: two items side by side on a phone are two
 * unreadable columns.
 *
 * A contained item is a card with its own edges, so `divide-y` belongs only to the uncontained
 * single-column case.
 */
const CARD_ITEM_CLASS = "[&>*]:rounded-xl [&>*]:border [&>*]:bg-card [&>*]:p-4 [&>*]:text-card-foreground";

const besideValue = computed<string[]>(() => (props.inlineLabel === true ? [BESIDE_VALUE, "min-w-0"] : []));

const itemsClass = computed<string[]>(() => {
    const tracks = props.grid === undefined
        ? ["grid-cols-1"]
        : gridColumnsClasses({ default: 1, sm: props.grid }, 1);

    if (!props.contained) {
        return props.grid === undefined
            ? ["mt-1 flex flex-col gap-4 divide-y divide-border", ...besideValue.value]
            : ["mt-1 grid gap-4", ...tracks, ...besideValue.value];
    }

    return ["mt-1 grid gap-4", ...tracks, CARD_ITEM_CLASS, ...besideValue.value];
});

/**
 * The column track list, inherited by every item row through a custom property because the rows
 * arrive through a slot and cannot take an inline style from here. A declared width becomes its
 * own track; the rest share the remaining space with `minmax(0, 1fr)`, so a long unbroken value
 * shrinks rather than widening the row. The tracks are a style because interpolated classes are
 * not generatable by the consumer's scanner.
 */
const gridStyle = computed(() => ({
    "--oriel-repeatable-columns": columns.value
        .map((column) => (column.width !== undefined && column.width !== "" ? column.width : "minmax(0, 1fr)"))
        .join(" "),
}));

/**
 * v5 applies a column's alignment to its heading only, and so does Oriel; an author aligning
 * values does it on the child entry, which has its own alignment().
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
    <!-- v-bind after data-slot, so the author's key wins; see fields/OrielFieldFrame.vue. -->
    <div
        data-slot="repeatable-entry"
        role="group"
        :aria-labelledby="label ? labelId : undefined"
        :data-inline-label="inlineLabel ? 'true' : undefined"
        :class="inlineLabel ? BESIDE_ENTRY : undefined"
        v-bind="extraEntryWrapperAttributes"
    >
        <div
            v-if="label"
            :id="labelId"
            data-slot="repeatable-entry-label"
            :class="hiddenLabel ? 'sr-only' : 'text-sm font-medium text-muted-foreground'"
        >
            {{ label }}
        </div>
        <!--
          An empty collection with no placeholder renders nothing, as a blank leaf entry does; a
          headed table over no rows would be worse than the empty state.
        -->
        <div v-if="isEmpty() && placeholder !== undefined" :class="['mt-1', ...besideValue]" data-slot="repeatable-entry-placeholder" v-bind="extraAttributes">
            {{ placeholder }}
        </div>

        <!--
          The table presentation. Below `sm` rows stay stacked label and value blocks and become a
          grid above it, the shape v5 reaches with a container query; a viewport breakpoint
          suffices, since Oriel's repeatable is not in a resizable panel.

          Every cell keeps its own <dt> label, visually hidden once the heading row appears. v5
          removes it and relies on a real <th scope="col">; these rows are divs, so no th can
          associate with them, and a removed label would leave each cell unnamed. The heading row
          is therefore aria-hidden: it is the visual naming, and the cells carry the programmatic
          one.
        -->
        <div
            v-else-if="isTable && !isEmpty()"
            data-slot="repeatable-entry-table"
            :class="['mt-1 overflow-hidden rounded-lg border border-border', ...besideValue]"
            :style="gridStyle"
            v-bind="extraAttributes"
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

        <!--
          Uncontained and ungridded, divide-y draws borders only between items, so no first-child
          exception is needed.
        -->
        <div
            v-else-if="!isEmpty()"
            :class="itemsClass"
            data-slot="repeatable-entry-items"
            v-bind="extraAttributes"
        >
            <slot />
        </div>
    </div>
</template>
