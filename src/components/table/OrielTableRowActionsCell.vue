<script setup lang="ts">
import { TableCell } from "@/components/ui/table";
import type { RowActionNode } from "@/lib/rowActions";
import OrielTableRowActions from "@/components/table/OrielTableRowActions.vue";

// The headed table's actions cell: the shared button row (OrielTableRowActions)
// inside a <td>. Columns-layout mode mounts the same buttons with no cell,
// because that mode has no table element at all (ADR-0034 L1).
//
// ALIGNMENT FOLLOWS THE POSITION (ADR-0071's amendment), and this was found by
// measuring rather than by reading. A table cell with no width of its own takes
// its share of the leftover track, so a LEADING actions cell measured 355px wide
// on the playground's labels table: right-aligned inside it, the buttons sat
// hard against the first data column with a wide gap behind them, reading as
// though they belonged to the value on their right rather than to the row.
//
// The alignment alone was not enough, and the second half was found on the
// screenshot rather than in the numbers. A `<table>` shares its leftover track
// across cells that declare no width, so a leading actions cell grew to 355px
// and left a ~220px HOLE between the buttons and the first data column, reading
// as a floating column of its own. Trailing, the same slack is invisible: it
// sits BEFORE right-aligned buttons that end at the table's edge and looks like
// padding. So a leading cell shrinks to its content (`w-0 whitespace-nowrap`)
// and the freed width goes to the data.
//
// THE TRAILING CELL SHRINKS TOO, as of 2026-09-10 (the tenth election's bundle
// 3), and the width decision is no longer about the POSITION at all. It is
// about whether the author declared an alignment. That is not the shape the
// item was filed in, and measuring killed the shape it was filed in.
//
// The filing said to give the trailing branch the same unconditional treatment
// the leading one had, on the reasoning that `recordActionsAlignment()` had
// just shipped and gave a repainted consumer a named way to say otherwise. It
// does not. A shrunk cell has NO free track, so every `justify-*` value inside
// it paints identically: measured on the playground's leading Labels table,
// the cell is 151px holding a 135px row holding 135px of buttons, with 8px of
// padding each side and nothing to justify within. Shrinking the trailing
// branch unconditionally would therefore have made the setter inert on the one
// position that is the DEFAULT, two days after it shipped, and it had a live
// consumer to flatten (the Collaborators table declares Center and measured
// 269px of track centring 131px of buttons, 77px each side).
//
// So: no declared alignment means the cell is worth its content, and a declared
// one means the cell keeps the track that alignment is a claim about. Tasks
// went from 195px for 103px of buttons to its content, handing 84px back to the
// data; Collaborators is untouched; and a consumer the repaint reaches gets
// today's look back by declaring `end`, which is what the filing assumed the
// opt-out already did. The same rule retires a latent defect on the leading
// branch, where a declared alignment was already inert for the same reason.
//
// `text-right` is DELETED rather than moved. ADR-0071 measured it inert
// against the flex row inside the cell, so it was doing nothing in either
// branch.
//
// `whitespace-nowrap` is KEPT, and it is REDUNDANT rather than inert, which is
// a different thing and was found while writing the gate's unit pin. The
// vendored TableCell already carries it unconditionally
// (`ui/table/TableCell.vue:13`), so every actions cell has been nowrap since
// before ADR-0071 named it, tracked cells included. It stays because deleting
// it would make the property depend on a vendored class this repo does not
// own (rule 2 keeps that file byte-identical to upstream), where deleting an
// inert class costs nothing. So `w-0` is the only discriminator between a
// shrunk cell and a tracked one, and the tests assert it as such.
//
// PAST v5, deliberately, and in both branches. v5 gives its actions cell only
// `whitespace-nowrap` and NO width class at any of its four positions
// (`packages/tables/resources/css/cell.css:60-62` at v5.8.1), while giving
// `w-1` to every other shrink cell it has, reorder handle, record checkbox and
// selection (`:56`, `:64`, `:121`). Its alignment goes on the inner div and
// never on the <td>, exactly as Oriel's does. So the actions cell is the odd
// one out in v5's own stylesheet, and this is the omit-inert-controls doctrine
// pointed the other way: parity is the floor.
//
// v5's markup is position-identical and its alignment comes from a separate
// `recordActionsAlignment()`, which SHIPPED on 2026-09-08 and is the `align`
// prop below. Its default is still derived per position rather than v5's flat
// End, which is the divergence recorded above; what changed is that an author
// who wants something else can now say so instead of living with the default.
defineProps<{
    actions: RowActionNode[];
    rowKey: string;
    /** True when this cell sits ahead of the data cells rather than after them. */
    leading?: boolean;
    /**
     * The wire's `recordActionsAlignment`, passed straight through, and also
     * the cell's WIDTH gate. It stays off the <td> as a text-align: a measured
     * pass proved `text-align` here is inert against the flex row inside, so
     * the justification belongs on that row. What is decided here is whether
     * there is a track for that justification to happen in, which is why the
     * width reads this prop and not `leading`.
     */
    align?: string;
    /** The row's reserved `_hiddenActions` (ADR-0080 D1), passed straight through. */
    hiddenActions?: string[];
}>();
</script>

<template>
    <TableCell data-slot="table-row-actions" :class="align === undefined ? 'w-0 whitespace-nowrap' : undefined">
        <OrielTableRowActions :actions="actions" :row-key="rowKey" :leading="leading" :align="align" :hidden-actions="hiddenActions" />
    </TableCell>
</template>
