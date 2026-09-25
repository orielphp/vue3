<script setup lang="ts">
import { computed, defineComponent, useId } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { textColor } from "@/lib/colorVariant";
import { resolveIcon } from "@/lib/iconRegistry";
import type { OrielNode } from "@/protocol";

/**
 * The shared field frame: one place drawing a field's label, hint, helper text, error message and
 * the ten extra-content positions around them. `useOrielField` owns the value half of a field's
 * job; this owns the chrome half, over the vendored `ui/field/**` primitives.
 *
 * It makes each extra-content position one insertion point. v5 declares ten position constants on
 * `Field` and eight on `Entry`, and its `FusedGroup` gets them by duplicating the field wrapper;
 * its fused-group child suppression swaps that one wrapper, possible only because there is one.
 *
 * It associates helper text and error message with the control: the frame mints the ids and hands
 * the control one `describedBy` through its scoped slot. axe does not catch a missing description
 * association, since it is not a violation rule.
 */
// `labelFor` defaults to true through withDefaults: Vue coerces an absent boolean prop to `false`,
// so a plain `labelFor?: boolean` would make every adapter that omits it look opted out, and every
// label would lose its `for`.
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
     * The control's own id. The frame never generates it: the adapter owns its control and its id,
     * and `for` must agree with what the adapter rendered.
     */
    controlId?: string;
    /**
     * Whether to point the label's `for` at the control. A composite control (a calendar popover,
     * a radio group) has no single labelable element, and a `for` aimed at a non-labelable id is
     * worse than none.
     */
    labelFor?: boolean;
    /**
     * Checkbox and toggle draw the control before the label and group the label, description and
     * error in a `FieldContent`, the vendored primitives' own pattern and the one structural
     * divergence among the adapters.
     */
    controlFirst?: boolean;
    orientation?: "horizontal" | "vertical";
    /** The wire node's named slots, carrying the ten extra-content positions. */
    slots?: Record<string, OrielNode[]>;
    /**
     * Raw, bound onto the wrapper below.
     *
     * The collision rule for every landing point: on a name collision the author's key wins, and
     * `class` concatenates (Vue merges class bindings).
     *
     * v5 has no single rule: `Toggle.php` merges the bag in as defaults, so the framework wins,
     * while `Textarea.php` starts from the bag, so the author wins on `id` and `disabled`. Oriel
     * picks the one rule reachable everywhere: the wrapper is shadcn's `<Field>` component, and
     * Vue gives a parent-supplied attribute precedence over its internal `role` and `data-slot`
     * whatever the template order, so "the frame wins" would need a name filter, which the raw
     * design forbids.
     *
     * The cost: an author's bag can replace a `role` or a `data-slot`, and only the axe gate would
     * notice the first; `docs/22-extra-attributes.md` says so.
     */
    extraFieldWrapperAttributes?: Record<string, unknown>;
}>(), { labelFor: true });

/** A fragment, so the chrome block is written once and only its wrapper varies. */
const Passthrough = defineComponent({
    name: "OrielFieldChrome",
    setup: (_, { slots }) => () => slots.default?.(),
});

const chromeWrapper = computed(() => (props.controlFirst === true ? FieldContent : Passthrough));

const uid = useId();
const descriptionId = computed(() => `${uid}-description`);
const errorId = computed(() => `${uid}-error`);

/**
 * The label's own id, handed out through the scoped slot as `labelledBy`. A `for` names a
 * labelable element, and several controls are not one: a radio group is a `role="radiogroup"`
 * container, and the file upload's real input is an sr-only sibling of a drop zone. Both name
 * themselves with `aria-labelledby` against this id; an `aria-label` copy would drop the
 * programmatic link to the visible label, a loss for voice control and label-in-name.
 */
const labelId = computed(() => `${uid}-label`);

const hasErrors = computed(() => (props.errors?.length ?? 0) > 0);

/**
 * The value the whole association rests on. Description first, then errors, the order they are
 * painted and the order that helps a reader: what the field wants, then what is wrong. Undefined
 * rather than an empty string with nothing to point at, so the attribute is absent.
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

/** A position's nodes, or an empty list; absent slots are minimised off the wire. */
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
                  The hint sits at the trailing edge, v5's placement. The icon carries its tooltip
                  text as a visually hidden name rather than relying on `title`, since an icon SVG
                  is `aria-hidden` and an unnamed icon tells a screen reader nothing. With no
                  tooltip the icon is decorative and hidden outright.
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
