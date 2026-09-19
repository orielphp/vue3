/**
 * The prop sets an adapter shares with its siblings, declared once.
 *
 * Every field adapter maps the same handful of wire keys — the name it binds to,
 * its label and helper text, and the three flags the core emits only when true.
 * Seventeen adapters declared those seven lines independently, and the six affix
 * keys were declared seven more times on top of the child component that owns
 * their shape, so adding one shared field concern to the protocol meant editing
 * seventeen files by hand and remembering all of them.
 *
 * These are TYPES ONLY, erased at compile time: Vue reads them to generate the
 * same runtime prop declarations the inline literals generated, so no rendered
 * output changes. Each adapter still spells out the props that are ITS OWN
 * (a default's type differs per field, and so do its tuners), which is where the
 * per-adapter reading value actually is.
 *
 * An adapter that declares only SOME of a set keeps its literal rather than
 * joining: adding a prop an adapter never declared would take that key out of
 * attribute fall-through, which is a behaviour change and not a cleanup.
 */
export interface OrielFieldProps {
    name?: string;
    label?: string;
    helperText?: string;
    disabled?: boolean;
    required?: boolean;
    live?: boolean;
    hiddenLabel?: boolean;
    /**
     * The hint family (ADR-0081). Drawn by `OrielFieldFrame` at the trailing
     * edge of the label row, so no adapter reads these itself — they are here
     * because Vue must DECLARE them for the node renderer to pass them through
     * instead of dropping them as unknown wire props (ADR-0002).
     */
    hint?: string;
    hintIcon?: string;
    hintIconTooltip?: string;
    hintColor?: string;
    /**
     * Author-supplied attributes on the field's WRAPPER element (ADR-0085),
     * v5's `extraFieldWrapperAttributes()`. RAW per ADR-0083 D1: no filtering,
     * escaping or allow-listing — an `onclick` here reaches the DOM exactly as
     * the author wrote it. Drawn by `OrielFieldFrame`, same reason as `hint`:
     * declared here so the node renderer stops dropping it as unknown.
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
