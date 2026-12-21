<script setup lang="ts">
import { useOrielField } from "@/composables/orielForm";

/**
 * The `hidden` field: a value that rides the form, dehydrates and validates like any other, with
 * no rendered control. It renders one `<input type="hidden">` and no field wrapper; core refuses
 * `label()` and `helperText()` on it, and `name` plus `default` is its whole prop surface.
 *
 * It must occupy no grid cell or flex slot, or a Hidden between two fields would paint a gap.
 * `input[type=hidden]` is `display: none !important` in the UA stylesheet, so it generates no box
 * where it lands directly, and the layout containers that wrap each child in an item div skip that
 * wrapper for a node that renders no box (see rendersNoBox() in lib/gridClasses), since the
 * wrapper would itself be the item.
 *
 * The value is read, never written: the submitted body comes from the form's state, not this
 * element. It renders at all so a reader inspecting the page can see the value.
 */
const props = defineProps<{
    name?: string;
    default?: string | number | boolean | bigint;
    extraAttributes?: Record<string, unknown>;
}>();

const { model } = useOrielField<string | number | boolean | bigint>(() => props.name, props.default ?? "");
</script>

<template>
    <input v-bind="extraAttributes" type="hidden" :name="name" :value="model">
</template>
