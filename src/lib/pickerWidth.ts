/**
 * The width tokens a dropdown PICKER menu speaks, shared by the Builder's block
 * picker and the rule builder's constraint picker (ADR-0063 V2 for the first,
 * the 2026-09-18 decision sitting for the second).
 *
 * v5's own mechanism: `w-screen` puts a REAL width under the `max-w-*` bound,
 * so the bound is what decides. Without it the vendored menu content is sized
 * to its trigger (`w-(--reka-dropdown-menu-trigger-width)`), which is how the
 * first build of these levers painted a multi-column grid into a ~128px menu: a
 * max-width over that is a bound over nothing. tailwind-merge collapses the two
 * `w-*` classes to this one (verified against the vendored cn()).
 *
 * Literal strings, never concatenated: the host's Tailwind scan reads the built
 * dist verbatim (the gridClasses rule), and check:classes pins each token.
 *
 * It lives here rather than beside one of its two consumers because they are
 * separate components with separate menus — the block picker is inside
 * OrielBuilder.vue and the constraint picker inside rulebuilder/OrielRuleList.vue
 * — and a second copy is how the two would drift from the one PHP `Width` enum
 * that feeds both.
 */
const PICKER_WIDTHS: Record<string, string> = {
    "xs": "w-screen max-w-xs",
    "sm": "w-screen max-w-sm",
    "md": "w-screen max-w-md",
    "lg": "w-screen max-w-lg",
    "xl": "w-screen max-w-xl",
    "2xl": "w-screen max-w-2xl",
    "3xl": "w-screen max-w-3xl",
    "4xl": "w-screen max-w-4xl",
    "5xl": "w-screen max-w-5xl",
    "6xl": "w-screen max-w-6xl",
    "7xl": "w-screen max-w-7xl",
    "screen": "w-screen max-w-[calc(100vw-2rem)]",
};

/**
 * The class for a wire width token, or undefined when there is none to apply.
 *
 * ADR-0002 tolerant runtime, the gridClasses posture: an out-of-vocabulary
 * token warns and is ignored rather than reaching the DOM as a class that
 * generates no CSS. The core `Width` enum makes that unreachable for a
 * PHP-built schema, so the branch exists for a hand-written wire tree.
 *
 * @param setter the authoring method's name, so the warning names what to fix.
 */
export function pickerWidthClass(width: string | undefined, setter: string): string | undefined {
    if (width === undefined) {
        return undefined;
    }

    const mapped = PICKER_WIDTHS[width];

    if (mapped === undefined) {
        console.warn(`[oriel] Ignoring an out-of-vocabulary ${setter} value:`, width);

        return undefined;
    }

    return mapped;
}
