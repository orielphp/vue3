<script setup lang="ts">
import { computed, defineComponent, inject, onMounted, ref, useId } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import OrielFieldLabelRow from "@/components/fields/OrielFieldLabelRow.vue";
import { Field, FieldContent, FieldDescription, FieldError } from "@/components/ui/field";
import { orielFusedKey } from "@/lib/fusedGroup";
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
    label?: string;
    hiddenLabel?: boolean;
    required?: boolean;
    helperText?: string;
    hint?: string;
    hintIcon?: string;
    hintIconTooltip?: string;
    hintColor?: string;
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
    /**
     * The server's resolved `inlineLabel` cascade: the label takes a column beside the control
     * from the `sm` breakpoint up and stacks above it below. `controlFirst` is moot while it
     * holds, as in v5, where an inline label cancels an inline control.
     */
    inlineLabel?: boolean;
    /**
     * The control's first row is shorter than a one line input, so an inline label sits level
     * with it instead of reserving an input's height. Moot unless `inlineLabel` holds.
     */
    shortRow?: boolean;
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
     * notice the first; the docs say so.
     */
    extraFieldWrapperAttributes?: Record<string, unknown>;
    /** v5's autofocus(): the control takes focus as it mounts, an Inertia visit included. */
    autofocus?: boolean;
}>(), { labelFor: true });

const root = ref<HTMLElement | { $el: HTMLElement } | null>(null);

// A control's own focusable part: not a reka bubble input or select, which sit aria-hidden.
const FOCUSABLE = 'input:not([type="hidden"]), textarea, select, button, [tabindex], [contenteditable="true"]';
const focusable = (element: Element | null): element is HTMLElement =>
    element instanceof HTMLElement && element.matches(FOCUSABLE) && element.getAttribute("aria-hidden") !== "true" && !element.matches(":disabled");

onMounted(() => {
    if (props.autofocus !== true) {
        return;
    }

    const element = root.value instanceof HTMLElement ? root.value : root.value?.$el;
    const own = props.controlId === undefined ? null : document.getElementById(props.controlId);
    // The label row's hint actions come first in the frame, so they are passed over.
    const candidates = [...(element?.querySelectorAll(FOCUSABLE) ?? [])].filter(
        (candidate): candidate is HTMLElement => focusable(candidate) && candidate.closest('[data-slot="field-label-row"]') === null,
    );
    // A roving group (radios, toggle buttons) may not have handed out its tab stop yet: then its chosen item, else its first.
    const target = focusable(own) && own.tabIndex >= 0 ? own : (candidates.find((candidate) => candidate.tabIndex >= 0) ?? candidates.find((candidate) => candidate.getAttribute("aria-checked") === "true") ?? candidates[0]);

    target?.focus();
});

/** A fragment, so the chrome block is written once and only its wrapper varies. */
const Passthrough = defineComponent({
    name: "OrielFieldChrome",
    setup: (_, { slots }) => () => slots.default?.(),
});

const chromeWrapper = computed(() => (props.controlFirst === true ? FieldContent : Passthrough));

/**
 * Inside a fused group the field draws frameless: its label stays as a visually hidden name (v5
 * leaves a fused member to its placeholder, which names nothing), and its helper, hint, error and
 * extra content positions go, the group owning one of each. The control points at the group's
 * error.
 */
const fused = inject(orielFusedKey, undefined);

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

/** A position's nodes, or an empty list; absent slots are minimised off the wire. */
function at(position: string): OrielNode[] {
    return (props.slots?.[position] ?? []).map(asWrapperAction);
}

/**
 * v5's Field::configureChildSchema(): an action in any of the wrapper's positions (a hint action
 * among them) defaults to a small link, an action group to small. An explicit variant or size wins.
 */
function asWrapperAction(node: OrielNode): OrielNode {
    if (node.type !== "action" && node.type !== "action-group") {
        return node;
    }

    const defaults = node.type === "action" ? { variant: "link", size: "sm" } : { size: "sm" };

    return { ...node, props: { ...defaults, ...node.props } };
}

const hasLabelRow = computed(
    () =>
        props.label !== undefined ||
        props.hint !== undefined ||
        props.hintIcon !== undefined ||
        at("before-label").length > 0 ||
        at("after-label").length > 0,
);

const beside = computed(() => props.inlineLabel === true);

// Complete literals, so Tailwind sees them and `check:classes` can grep them from the bundle.
const BESIDE_FIELD = "sm:grid sm:grid-cols-3 sm:items-start sm:gap-x-4";
const LABEL_COLUMN = "flex min-w-0 flex-col gap-2";
const CONTENT_COLUMN = "flex min-w-0 flex-col gap-2 sm:col-span-2";
// Level with a one row control: a text input, select or picker is h-9, a switch or box is shorter.
const LABEL_ROW_TALL = "sm:min-h-9";
const CONTROL_ROW_SHORT = "flex min-h-5 items-center";
</script>

<template>
    <div v-if="fused" ref="root" data-slot="fused-member" class="min-w-0" :data-oriel-autofocus="autofocus === true ? '' : undefined">
        <OrielFieldLabelRow
            v-if="label"
            hidden-label
            :label="label"
            :label-id="labelId"
            :control-id="controlId"
            :label-for="labelFor"
            :before-label="[]"
            :after-label="[]"
        />
        <slot
            name="control"
            :described-by="errors?.[0] !== undefined && errors[0] === fused.shownMessage.value ? fused.describedBy.value : undefined"
            :labelled-by="label ? labelId : undefined"
        />
    </div>
    <Field
        v-else
        ref="root"
        :data-oriel-autofocus="autofocus === true ? '' : undefined"
        :data-invalid="error ? true : undefined"
        :data-inline-label="beside ? 'true' : undefined"
        :orientation="beside ? 'vertical' : orientation"
        :class="beside ? BESIDE_FIELD : undefined"
        v-bind="extraFieldWrapperAttributes"
    >
        <template v-if="beside">
            <div data-slot="field-label-col" :class="LABEL_COLUMN">
                <OrielNodeRenderer v-for="node in at('above-label')" :key="node.key" :node="node" />
                <OrielFieldLabelRow
                    v-if="hasLabelRow"
                    :class="controlFirst || shortRow ? undefined : LABEL_ROW_TALL"
                    wrap
                    :label="label"
                    :label-id="labelId"
                    :control-id="controlId"
                    :hidden-label="hiddenLabel"
                    :required="required"
                    :label-for="labelFor"
                    :hint="hint"
                    :hint-icon="hintIcon"
                    :hint-icon-tooltip="hintIconTooltip"
                    :hint-color="hintColor"
                    :before-label="at('before-label')"
                    :after-label="at('after-label')"
                />
                <OrielNodeRenderer v-for="node in at('below-label')" :key="node.key" :node="node" />
            </div>

            <div data-slot="field-content-col" :class="CONTENT_COLUMN">
                <OrielNodeRenderer v-for="node in at('above-content')" :key="node.key" :node="node" />
                <OrielNodeRenderer v-for="node in at('before-content')" :key="node.key" :node="node" />
                <div v-if="controlFirst" :class="CONTROL_ROW_SHORT">
                    <slot name="control" :described-by="describedBy" :labelled-by="label ? labelId : undefined" />
                </div>
                <slot v-else name="control" :described-by="describedBy" :labelled-by="label ? labelId : undefined" />
                <OrielNodeRenderer v-for="node in at('after-content')" :key="node.key" :node="node" />
                <OrielNodeRenderer v-for="node in at('below-content')" :key="node.key" :node="node" />

                <FieldDescription v-if="helperText" :id="descriptionId">{{ helperText }}</FieldDescription>

                <OrielNodeRenderer v-for="node in at('above-error-message')" :key="node.key" :node="node" />
                <FieldError :id="errorId" :errors="errors" />
                <OrielNodeRenderer v-for="node in at('below-error-message')" :key="node.key" :node="node" />
            </div>
        </template>

        <template v-else>
            <OrielNodeRenderer v-for="node in at('above-label')" :key="node.key" :node="node" />

            <slot v-if="controlFirst" name="control" :described-by="describedBy" :labelled-by="label ? labelId : undefined" />

            <component :is="chromeWrapper">
                <OrielFieldLabelRow
                    v-if="hasLabelRow"
                    :label="label"
                    :label-id="labelId"
                    :control-id="controlId"
                    :hidden-label="hiddenLabel"
                    :required="required"
                    :label-for="labelFor"
                    :hint="hint"
                    :hint-icon="hintIcon"
                    :hint-icon-tooltip="hintIconTooltip"
                    :hint-color="hintColor"
                    :before-label="at('before-label')"
                    :after-label="at('after-label')"
                />

                <OrielNodeRenderer v-for="node in at('below-label')" :key="node.key" :node="node" />

                <!--
                  On a control-first field these sit under the label, as around v5's empty inline
                  content.
                -->
                <OrielNodeRenderer v-for="node in at('above-content')" :key="node.key" :node="node" />
                <OrielNodeRenderer v-for="node in at('before-content')" :key="node.key" :node="node" />
                <slot v-if="!controlFirst" name="control" :described-by="describedBy" :labelled-by="label ? labelId : undefined" />
                <OrielNodeRenderer v-for="node in at('after-content')" :key="node.key" :node="node" />
                <OrielNodeRenderer v-for="node in at('below-content')" :key="node.key" :node="node" />

                <FieldDescription v-if="helperText" :id="descriptionId">{{ helperText }}</FieldDescription>

                <OrielNodeRenderer v-for="node in at('above-error-message')" :key="node.key" :node="node" />
                <FieldError :id="errorId" :errors="errors" />
                <OrielNodeRenderer v-for="node in at('below-error-message')" :key="node.key" :node="node" />
            </component>
        </template>
    </Field>
</template>
