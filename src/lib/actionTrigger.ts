import { cn } from "@/lib/utils";

/**
 * v5's five action sizes, restating the vendored button sizes as plain classes so a declared size
 * is appended after a host's own and wins over it: a table row draws its actions small, as v5's
 * row actions default to `Size::Small`, and an explicit size() overrides that there too. `xl` is
 * `lg` one step taller, as on ToggleButtons.
 */
const SIZE_CLASS: Record<string, string> = {
    xs: "h-6 gap-1 px-2 text-xs [&_svg:not([class*=size-])]:size-3",
    sm: "h-7 gap-1 px-2.5 text-[calc(var(--spacing)*3.2)] [&_svg:not([class*=size-])]:size-3.5",
    md: "h-8 gap-1.5 px-2.5 text-sm",
    lg: "h-9 gap-1.5 px-2.5 text-sm",
    xl: "h-10 gap-1.5 px-3 text-sm",
};

/** The same five as squares, whole sizes so a declared one beats a host's width as well. */
const ICON_BUTTON_SIZE_CLASS: Record<string, string> = {
    xs: "size-6 [&_svg:not([class*=size-])]:size-3",
    sm: "size-7 [&_svg:not([class*=size-])]:size-3.5",
    md: "size-8",
    lg: "size-9",
    xl: "size-10",
};

/**
 * The size classes for an action's button or a group's trigger. An icon button with no declared
 * size is square at whatever height its host gives it.
 */
export function triggerSizeClass(size: unknown, iconOnly: boolean): string {
    const sized = typeof size === "string" ? (iconOnly ? ICON_BUTTON_SIZE_CLASS : SIZE_CLASS)[size] : undefined;

    return cn(sized, iconOnly && "px-0 aspect-square");
}
