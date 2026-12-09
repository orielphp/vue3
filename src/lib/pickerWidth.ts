import { ownEntry } from "@/lib/ownEntry";

/**
 * The width tokens a dropdown picker menu speaks, shared by the Builder's block picker and the
 * rule builder's constraint picker.
 *
 * v5's mechanism: `w-screen` puts a real width under the `max-w-*` bound, so the bound decides.
 * Without it the vendored menu is sized to its trigger (`w-(--reka-dropdown-menu-trigger-width)`)
 * and a max-width bounds nothing. tailwind-merge collapses the two `w-*` classes to this one.
 *
 * Literal strings, never concatenated, for the host's Tailwind scan; check:classes pins each
 * token. Shared here so the two pickers cannot drift from the one PHP `Width` enum feeding both.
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
    "full": "w-screen max-w-full",
};

/**
 * The class for a wire width token, or undefined when there is none to apply. An out-of-vocabulary
 * token warns and is ignored rather than reaching the DOM as a class with no CSS; the core `Width`
 * enum makes that unreachable for a PHP-built schema.
 *
 * @param setter the authoring method's name, so the warning names what to fix.
 */
export function pickerWidthClass(width: string | undefined, setter: string): string | undefined {
    if (width === undefined) {
        return undefined;
    }

    const mapped = ownEntry(PICKER_WIDTHS, width);

    if (mapped === undefined) {
        console.warn(`[oriel] Ignoring an out-of-vocabulary ${setter} value:`, width);

        return undefined;
    }

    return mapped;
}
