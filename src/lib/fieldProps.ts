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
