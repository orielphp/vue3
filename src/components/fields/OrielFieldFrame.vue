<script setup lang="ts">
import { computed, defineComponent, useId } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { textColor } from "@/lib/colorVariant";
import { resolveIcon } from "@/lib/iconRegistry";
import type { OrielNode } from "@/protocol";

/**
 * The shared field frame: one place that draws a field's label, hint, helper
 * text, error message and the ten extra-content positions around them.
 *
 * WHY THIS EXISTS, and it is an EXTRACTION rather than new markup. Twenty-one
 * adapters each composed `<Field>/<FieldLabel>/<FieldDescription>/<FieldError>`
 * in the same order, over the same vendored `ui/field/**` primitives, with the
 * same `v-if="label"` and `v-if="helperText"` gates written out by hand.
 * `useOrielField` owns the VALUE half of a field's shared job and always did;
 * this is the CHROME half, which had no owner.
 *
 * IT IS ALSO WHAT MAKES THE EXTRA-CONTENT POSITIONS ONE INSERTION POINT EACH.
 * Filament v5 declares ten position constants on `Field` and eight on `Entry`,
 * and its own `FusedGroup` gets them by DUPLICATING the field wrapper — its
 * `toEmbeddedHtml()` says so in a comment ("same as `Field::wrapEmbeddedHtml()`
 * but with custom errors"). v5's fused-group child suppression is a swap of that
 * one wrapper (`fieldWrapperView('filament-forms::plain-field-wrapper')`), which
 * is only expressible because there IS one wrapper to swap. There was none here.
 *
 * THE ACCESSIBILITY FIX THE EXTRACTION BUYS, and it is not cosmetic. Before this
 * component no field adapter associated its helper text or its error message
 * with its control: `aria-describedby` appeared eight times across the renderer
 * and not once on a field's input, against a positive control of thirty-five
 * `aria-invalid` sites. A screen reader announced the control and its name and
 * stopped. axe does not catch this — a missing description association is not a
 * violation rule — which is how it survived a suite that gates accessibility on
 * every page in both modes. The frame mints the ids and hands the control one
 * `describedBy` through its scoped slot, so the association is made once rather
 * than twenty-one times or never.
 */
// `labelFor` DEFAULTS TO TRUE through withDefaults, and that is load-bearing
// rather than tidy. Vue coerces an ABSENT boolean prop to `false`, never to
// `undefined`, so a plain `labelFor?: boolean` made every adapter that does not
// mention it look like one that had opted out, and the label lost its `for` on
// all twenty-one fields at once. axe caught it as `label` (critical) the moment
// the browser suite ran, which is the same coercion the checkbox's `inline` and
// the date picker's `native` already carry a withDefaults for.
const props = withDefaults(defineProps<{
    /** The visible label. An adapter with no label passes nothing. */
    label?: string;
    /** Keep the label as the accessible name, hide it visually. */
    hiddenLabel?: boolean;
    required?: boolean;
    helperText?: string;
    hint?: string;
    hintIcon?: string;
    hintIconTooltip?: string;
    hintColor?: string;
    /** The resolved messages for this field, as `useOrielField` returns them. */
    errors?: string[];
    /** Truthy when the field is invalid; drives `data-invalid` on the wrapper. */
    error?: string;
    /**
     * The control's own id. The frame never generates it: the adapter owns its
     * control and therefore its id, and `for` has to agree with what the adapter
     * actually rendered.
     */
    controlId?: string;
    /**
     * Whether to point the label's `for` at the control. A composite control (a
     * calendar popover, a radio group) has no single labelable element, and a
     * `for` aimed at a non-labelable id is worse than none.
     */
    labelFor?: boolean;
    /**
     * Checkbox and toggle draw the control BEFORE the label and group the label,
     * description and error inside a `FieldContent`. That is the one structural
     * divergence among the twenty-one, and it is the vendored primitives' own
     * pattern rather than a special case invented here.
     */
    controlFirst?: boolean;
    orientation?: "horizontal" | "vertical";
    /** The wire node's named slots, carrying the ten extra-content positions. */
    slots?: Record<string, OrielNode[]>;
    /**
     * ADR-0085. RAW per ADR-0083 D1, bound onto the wrapper below.
     *
     * THE COLLISION RULE, one for all five landing points: on a name collision
     * THE AUTHOR'S KEY WINS, and `class` is the exception that concatenates
     * (Vue merges class bindings rather than picking a winner, so an author's
     * class adds to this component's own).
     *
     * It is not faithfulness — v5 has no single rule to be faithful to.
     * `Toggle.php:55-63` builds the framework's attributes first and merges the
     * bag in as defaults, so the framework wins there; `Textarea.php:87` starts
     * FROM the bag and merges the framework's in, so the author wins on `id`
     * and `disabled`. Oriel picks one rule and picks this one because it is the
     * only one reachable everywhere. Measured on this file: the wrapper is
     * shadcn's `<Field>` COMPONENT, and Vue gives a parent-supplied attribute
     * precedence over that component's own internal `role` and `data-slot`
     * whatever the template order is, so "the frame wins" could only be had by
     * stripping those names out of the bag — a name filter, which is the one
     * thing the RAW verdict forbids.
     *
     * The cost is real and is recorded rather than hidden: an author's bag can
     * replace a `role` or a `data-slot`, and the axe gate is the only thing
     * that would notice the first. That is the same trust the channel already
     * asks for, and `docs/22-extra-attributes.md` says so.
     */
    extraFieldWrapperAttributes?: Record<string, unknown>;
}>(), { labelFor: true });

/**
 * A fragment, so the chrome block is written ONCE and only its wrapper varies.
 * Duplicating the block under a `v-if`/`v-else` would put the frame's whole
 * point — one composition — back into two places.
 */
const Passthrough = defineComponent({
    name: "OrielFieldChrome",
    setup: (_, { slots }) => () => slots.default?.(),
});

const chromeWrapper = computed(() => (props.controlFirst === true ? FieldContent : Passthrough));

const uid = useId();
const descriptionId = computed(() => `${uid}-description`);
const errorId = computed(() => `${uid}-error`);

/**
 * The label's own id, handed out through the scoped slot as `labelledBy`.
 *
 * A `for` names a LABELABLE element, and several controls here are not one: a
 * radio group is a `role="radiogroup"` container, and the file upload's real
 * input is an sr-only sibling of a drop zone. Both named themselves with
 * `aria-labelledby` pointing at an id the adapter put on its own FieldLabel,
 * and when the frame took the label over that id had nowhere to come from.
 * Handing it back is what keeps those two as well named as they were —
 * substituting `aria-label` would have dropped the programmatic link between
 * the visible label and the control, which is a real loss for voice control
 * and for label-in-name, and their own tests caught exactly that.
 */
const labelId = computed(() => `${uid}-label`);

const hasErrors = computed(() => (props.errors?.length ?? 0) > 0);

/**
 * The one value the whole association rests on. Description first, then errors,
 * because that is the order they are painted and the order a reader benefits
 * from hearing: what the field wants, then what is wrong with it. Undefined
 * rather than an empty string when there is nothing to point at, so the
 * attribute is absent rather than present and empty.
 */
const describedBy = computed<string | undefined>(() => {
    const ids = [props.helperText ? descriptionId.value : null, hasErrors.value ? errorId.value : null].filter(
        (id): id is string => id !== null,
    );

    return ids.length > 0 ? ids.join(" ") : undefined;
});

const hintIconComponent = computed(() => (props.hintIcon === undefined ? null : resolveIcon(props.hintIcon)));

const hintColorClass = computed(() => textColor(props.hintColor, "field hint"));

const hasHintRow = computed(() => props.hint !== undefined || props.hintIcon !== undefined);

/** A position's nodes, or an empty list. Absent slots minimise away on the wire. */
function at(position: string): OrielNode[] {
    return props.slots?.[position] ?? [];
}

const hasLabelRow = computed(
    () =>
        props.label !== undefined ||
        hasHintRow.value ||
        at("before-label").length > 0 ||
        at("after-label").length > 0,
);
</script>

<template>
    <Field :data-invalid="error ? true : undefined" :orientation="orientation" v-bind="extraFieldWrapperAttributes">
        <OrielNodeRenderer v-for="node in at('above-label')" :key="node.key" :node="node" />

        <slot v-if="controlFirst" name="control" :described-by="describedBy" :labelled-by="label ? labelId : undefined" />

        <component :is="chromeWrapper">
            <div
                v-if="hasLabelRow"
                data-slot="field-label-row"
                class="flex w-full items-center justify-between gap-2"
            >
                <div class="flex min-w-0 items-center gap-1.5">
                    <OrielNodeRenderer v-for="node in at('before-label')" :key="node.key" :node="node" />
                    <FieldLabel
                        v-if="label"
                        :id="labelId"
                        :for="labelFor ? controlId : undefined"
                        :class="hiddenLabel ? 'sr-only' : undefined"
                    >
                        {{ label }}<span v-if="required" aria-hidden="true" class="text-destructive"> *</span>
                    </FieldLabel>
                    <OrielNodeRenderer v-for="node in at('after-label')" :key="node.key" :node="node" />
                </div>

                <!--
                    The hint sits at the trailing edge, which is v5's placement.
                    The icon carries its tooltip text as a visually hidden name
                    rather than relying on `title` alone, because v5's own Icon
                    records that an icon SVG is `aria-hidden` and an unnamed icon
                    tells a screen reader nothing. With no tooltip the icon is
                    decorative and is hidden outright rather than announced as an
                    unnamed graphic.
                -->
                <span
                    v-if="hasHintRow"
                    data-slot="field-hint"
                    :class="['flex shrink-0 items-center gap-1 text-sm', hintColorClass || 'text-muted-foreground']"
                >
                    <span v-if="hint">{{ hint }}</span>
                    <span
                        v-if="hintIconComponent"
                        data-slot="field-hint-icon"
                        class="inline-flex items-center"
                        :title="hintIconTooltip"
                    >
                        <component :is="hintIconComponent" aria-hidden="true" class="size-4" />
                        <span v-if="hintIconTooltip" class="sr-only">{{ hintIconTooltip }}</span>
                    </span>
                </span>
            </div>

            <OrielNodeRenderer v-for="node in at('below-label')" :key="node.key" :node="node" />

            <template v-if="!controlFirst">
                <OrielNodeRenderer v-for="node in at('above-content')" :key="node.key" :node="node" />
                <OrielNodeRenderer v-for="node in at('before-content')" :key="node.key" :node="node" />
                <slot name="control" :described-by="describedBy" :labelled-by="label ? labelId : undefined" />
                <OrielNodeRenderer v-for="node in at('after-content')" :key="node.key" :node="node" />
                <OrielNodeRenderer v-for="node in at('below-content')" :key="node.key" :node="node" />
            </template>

            <FieldDescription v-if="helperText" :id="descriptionId">{{ helperText }}</FieldDescription>

            <OrielNodeRenderer v-for="node in at('above-error-message')" :key="node.key" :node="node" />
            <FieldError :id="errorId" :errors="errors" />
            <OrielNodeRenderer v-for="node in at('below-error-message')" :key="node.key" :node="node" />
        </component>
    </Field>
</template>
