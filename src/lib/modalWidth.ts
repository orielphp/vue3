import { ownEntry } from "@/lib/ownEntry";

/**
 * The width tokens map to the dialog's max-width, overriding the vendored default through
 * tailwind-merge. Absent falls back to v5's default for an action's modal, 4xl (core ADR-0018 amendment).
 */
export const WIDTHS: Record<string, string> = {
    xs: "sm:max-w-xs",
    sm: "sm:max-w-sm",
    md: "sm:max-w-md",
    lg: "sm:max-w-lg",
    xl: "sm:max-w-xl",
    "2xl": "sm:max-w-2xl",
    "3xl": "sm:max-w-3xl",
    "4xl": "sm:max-w-4xl",
    "5xl": "sm:max-w-5xl",
    "6xl": "sm:max-w-6xl",
    "7xl": "sm:max-w-7xl",
    screen: "sm:max-w-[calc(100vw-2rem)]",
    full: "sm:max-w-full",
};

/**
 * The vendored SheetContent pins its width behind a data-[side] variant, so a plain sm:max-w-*
 * never wins the merge. These are the same tokens at that variant's specificity, as literals
 * because the host's Tailwind scan cannot follow a constructed class name.
 */
const SHEET_WIDTHS: Record<string, string> = {
    xs: "data-[side=right]:sm:max-w-xs data-[side=left]:sm:max-w-xs",
    sm: "data-[side=right]:sm:max-w-sm data-[side=left]:sm:max-w-sm",
    md: "data-[side=right]:sm:max-w-md data-[side=left]:sm:max-w-md",
    lg: "data-[side=right]:sm:max-w-lg data-[side=left]:sm:max-w-lg",
    xl: "data-[side=right]:sm:max-w-xl data-[side=left]:sm:max-w-xl",
    "2xl": "data-[side=right]:sm:max-w-2xl data-[side=left]:sm:max-w-2xl",
    "3xl": "data-[side=right]:sm:max-w-3xl data-[side=left]:sm:max-w-3xl",
    "4xl": "data-[side=right]:sm:max-w-4xl data-[side=left]:sm:max-w-4xl",
    "5xl": "data-[side=right]:sm:max-w-5xl data-[side=left]:sm:max-w-5xl",
    "6xl": "data-[side=right]:sm:max-w-6xl data-[side=left]:sm:max-w-6xl",
    "7xl": "data-[side=right]:sm:max-w-7xl data-[side=left]:sm:max-w-7xl",
    screen: "data-[side=right]:sm:max-w-[calc(100vw-2rem)] data-[side=left]:sm:max-w-[calc(100vw-2rem)]",
    full: "data-[side=right]:sm:max-w-full data-[side=left]:sm:max-w-full",
};

/** A centred dialog taller than the viewport scrolls within itself, since it is fixed and the page behind it cannot move. */
export const DIALOG_SCROLL = "max-h-[calc(100dvh-var(--spacing)*8)] overflow-y-auto";

/** A modal's max-width class for an Action's `modal.width` token, shared by every modal surface. */
export function modalWidthClass(width: string | undefined, slideOver: boolean): string {
    if (slideOver) {
        return (width ? ownEntry(SHEET_WIDTHS, width) : undefined) ?? "data-[side=right]:sm:max-w-4xl data-[side=left]:sm:max-w-4xl";
    }

    return (width ? ownEntry(WIDTHS, width) : undefined) ?? "sm:max-w-4xl";
}

/**
 * The vendored AlertDialogContent pins its width behind `data-[size=default]`, so a confirmation's
 * tokens carry that variant, as the sheet's do theirs.
 */
const CONFIRM_WIDTHS: Record<string, string> = {
    xs: "data-[size=default]:sm:max-w-xs",
    sm: "data-[size=default]:sm:max-w-sm",
    md: "data-[size=default]:sm:max-w-md",
    lg: "data-[size=default]:sm:max-w-lg",
    xl: "data-[size=default]:sm:max-w-xl",
    "2xl": "data-[size=default]:sm:max-w-2xl",
    "3xl": "data-[size=default]:sm:max-w-3xl",
    "4xl": "data-[size=default]:sm:max-w-4xl",
    "5xl": "data-[size=default]:sm:max-w-5xl",
    "6xl": "data-[size=default]:sm:max-w-6xl",
    "7xl": "data-[size=default]:sm:max-w-7xl",
    screen: "data-[size=default]:sm:max-w-[calc(100vw-2rem)]",
    full: "data-[size=default]:sm:max-w-full",
};

/** A confirmation's max-width: its own `modal.width`, else v5's md for a confirmation. */
export function confirmationWidthClass(width: string | undefined): string {
    return (width ? ownEntry(CONFIRM_WIDTHS, width) : undefined) ?? "data-[size=default]:sm:max-w-md";
}
