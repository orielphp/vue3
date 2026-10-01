/**
 * The prop sets an adapter shares with its siblings, declared once, so a shared field concern is
 * one edit. Types only: Vue generates the same runtime prop declarations the inline literals did.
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
     * Author-supplied attributes on the field's wrapper element, v5's
     * `extraFieldWrapperAttributes()`. Raw: no filtering, escaping or allow-listing, so an
     * `onclick` reaches the DOM as written. Drawn by `OrielFieldFrame` and declared here for the
     * same reason as `hint`.
     */
    extraFieldWrapperAttributes?: Record<string, unknown>;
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
