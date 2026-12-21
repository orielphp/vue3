import { mergeProps } from "vue";
import type { OrielNode } from "@/protocol";

/**
 * The prop sets an adapter shares with its siblings, declared once, so a shared field concern
 * is one edit. The interfaces are types only: Vue generates the same runtime prop declarations as inline literals.
 * Each adapter still declares its own props.
 *
 * An adapter that declares only some of a set keeps its literal: declaring a prop it never had
 * would take that key out of attribute fall-through.
 */
export interface OrielFieldProps {
    name?: string;
    label?: string;
    helperText?: string;
    disabled?: boolean;
    required?: boolean;
    live?: boolean;
    hiddenLabel?: boolean;
    /** The server's resolved `inlineLabel` cascade, drawn by `OrielFieldFrame`. */
    inlineLabel?: boolean;
    /**
     * The hint family, drawn by `OrielFieldFrame` at the trailing edge of the label row. Declared
     * here so the node renderer passes them through instead of dropping them as unknown wire
     * props.
     */
    hint?: string;
    hintIcon?: string;
    hintIconTooltip?: string;
    hintColor?: string;
    /**
     * Author-supplied attributes on the field's wrapper element. Raw: no filtering, escaping or
     * allow-listing, so an `onclick` reaches the DOM as written. Drawn by `OrielFieldFrame` and
     * declared here for the same reason as `hint`.
     */
    extraFieldWrapperAttributes?: Record<string, unknown>;
    /**
     * v5's base `extraAttributes()`, on the element v5 gives it for each field type (the input
     * wrapper, the group, the control itself). Raw, like the others. Each adapter binds it ahead of
     * its own attributes, so the adapter's `data-slot`, `id`, `name`, `dir` and ARIA win and only
     * `class`, `style` and handlers layer.
     */
    extraAttributes?: Record<string, unknown>;
    /**
     * Author-supplied attributes on the field's own control, sent by the field types v5 gives the
     * setter. Raw, like the wrapper bag. Each adapter binds it on its control after its own
     * attributes, so the author's key wins.
     */
    extraInputAttributes?: Record<string, unknown>;
    /** v5's autofocus(), on every field as v5 has it; the field types v5's views give it hand it to `OrielFieldFrame`. */
    autofocus?: boolean;
}

/**
 * The affix keys, shared by the six fields that draw one and by `OrielTextEntry`,
 * which renders the same decoration on a read-only surface.
 */
export interface OrielAffixProps {
    prefix?: string;
    suffix?: string;
    prefixIcon?: string;
    suffixIcon?: string;
    prefixIconColor?: string;
    suffixIconColor?: string;
}

/**
 * The eleven keys every field adapter hands to `OrielFieldFrame`, read off its own props and node,
 * so a new frame prop is one edit here. Bound as `v-bind="frameProps(props)"`.
 */
export function frameProps(props: OrielFieldProps & { node?: OrielNode }) {
    return {
        label: props.label,
        hiddenLabel: props.hiddenLabel,
        inlineLabel: props.inlineLabel,
        required: props.required,
        helperText: props.helperText,
        hint: props.hint,
        hintIcon: props.hintIcon,
        hintIconTooltip: props.hintIconTooltip,
        hintColor: props.hintColor,
        extraFieldWrapperAttributes: props.extraFieldWrapperAttributes,
        slots: props.node?.slots,
    };
}

/** The attributes a control owns; the base bag never sets them, so the control stays named and reachable. */
const OWN_KEYS = new Set(["id", "name", "dir", "role", "data-slot", "aria-label", "aria-labelledby", "aria-describedby", "aria-invalid", "aria-required", "aria-checked"]);

/**
 * v5 merges the base and input bags on one element for a checkbox and the rule builder: the base
 * first, the input bag after it, so the input bag keeps its right to override. A single
 * `v-bind` carries both, since Vue refuses two on one element, so the base bag loses the keys the
 * control owns here instead of by position.
 */
export function baseThenInput(base?: Record<string, unknown>, input?: Record<string, unknown>) {
    const kept = Object.fromEntries(Object.entries(base ?? {}).filter(([key]) => !OWN_KEYS.has(key)));

    return mergeProps(kept, input ?? {});
}
