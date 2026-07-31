<script setup lang="ts">
import { useOrielField } from "@/composables/orielForm";

/**
 * The ADR-0049 `hidden` field: a value that rides the form, dehydrates, and
 * validates like any other, with no rendered control at all.
 *
 * It renders ONE element, an `<input type="hidden">`, and no field wrapper: no
 * Field, no label, no helper text, no error slot. Core refuses `label()` and
 * `helperText()` on this field outright, so there is nothing here that could
 * draw them, and `name` plus `default` is the entire prop surface the wire ever
 * carries.
 *
 * LAYOUT: the element must not occupy a grid cell or a flex slot, or a Hidden
 * between two visible fields would paint a blank gap. Two things secure that.
 * First, `input[type=hidden]` is `display: none !important` in the UA stylesheet,
 * so it generates no box and is neither a flex item nor a grid item wherever it
 * lands directly (a form's own column, a stack). Second, the layout containers
 * that WRAP each child in an item div (grid, section and fieldset content, flex)
 * skip that wrapper for a node that renders no box, because the wrapper itself
 * would be the grid item and no `display: none` on the input inside it could
 * undo that. See rendersNoBox() in lib/gridClasses.
 *
 * The value is read but never written: nothing here can change it, and the
 * submitted body comes from the form's own state rather than from this element,
 * so the binding is one-way by design. The element renders at all because a
 * hidden field the browser cannot show anywhere is invisible to a reader
 * inspecting the page, and this is the one place it can be seen.
 */
const props = defineProps<{
    name?: string;
    default?: string | number | boolean;
}>();

const { model } = useOrielField<string | number | boolean>(() => props.name, props.default ?? "");
</script>

<template>
    <input type="hidden" :name="name" :value="model">
</template>
