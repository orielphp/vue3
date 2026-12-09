import { ownEntry } from "@/lib/ownEntry";

/**
 * The Width tokens as a bare max-width class, shared by the simple page's card and the shell's
 * content. Literals, so Tailwind's scan sees them; `full` is no limit.
 */
const MAX_WIDTHS: Record<string, string> = {
    xs: "max-w-xs",
    sm: "max-w-sm",
    md: "max-w-md",
    lg: "max-w-lg",
    xl: "max-w-xl",
    "2xl": "max-w-2xl",
    "3xl": "max-w-3xl",
    "4xl": "max-w-4xl",
    "5xl": "max-w-5xl",
    "6xl": "max-w-6xl",
    "7xl": "max-w-7xl",
    screen: "max-w-screen",
    full: "max-w-full",
};

/** A Width token's class, else the token itself as the class string v5's layout accepts. */
export const maxWidthClass = (token: string): string => ownEntry(MAX_WIDTHS, token) ?? token;
