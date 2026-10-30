import { clampAlt, colorStyle, cssColor, dimension, gridBreakpoint, gridTrack, isStorableColorName } from "@/lib/richContentBelt";

/**
 * The rich editor's tail extensions: v5's small mark, lead block, text colour and grid, and the
 * attribute definitions the image takes for a resize and an alt. Tiptap is an optional peer, so its
 * constructors arrive as arguments, as for the merge tag. Every attribute is read through the belt
 * table in `richContentBelt.ts` and written in exactly the shape the server's belt keeps.
 */

type Attributes = Record<string, unknown>;

/**
 * The class tokens the server's `AlignmentClassSanitizer::ALIASES` reads as Oriel's: v5's
 * own names, accepted on parse only.
 */
const hasClass = (element: HTMLElement, oriel: string, v5: string): boolean => element.classList.contains(oriel) || element.classList.contains(v5);

export interface TailDependencies {
    Node: { create(config: Record<string, unknown>): unknown };
    Mark: { create(config: Record<string, unknown>): unknown };
    mergeAttributes(...attributes: Attributes[]): Attributes;
}

export interface TextColorEntry {
    label: string;
    color: string;
    darkColor?: string;
}

interface CommandProps {
    commands: {
        setMark(name: string, attributes?: Attributes): boolean;
        unsetMark(name: string): boolean;
        toggleMark(name: string): boolean;
        toggleWrap(name: string): boolean;
        insertContent(content: unknown): boolean;
    };
}

/** v5's `small` mark, which writes `<small>`. */
export function createSmall(deps: TailDependencies): unknown {
    return deps.Mark.create({
        name: "small",
        parseHTML: () => [{ tag: "small" }],
        renderHTML: ({ HTMLAttributes }: { HTMLAttributes: Attributes }) => ["small", HTMLAttributes, 0],
        addCommands: () => ({
            toggleSmall:
                () =>
                ({ commands }: CommandProps) =>
                    commands.toggleMark("small"),
        }),
    });
}

/**
 * v5's `lead` block: a wrapper around paragraphs. Stored as `<div class="oriel-lead">`, v5's
 * `class="lead"` behind the same `oriel-` prefix the alignment classes carry, so a stored token
 * cannot collide with a class the host page already styles.
 */
export function createLead(deps: TailDependencies): unknown {
    return deps.Node.create({
        name: "lead",
        group: "block",
        content: "block+",
        parseHTML: () => [{ tag: "div", getAttrs: (element: HTMLElement) => (hasClass(element, "oriel-lead", "lead") ? null : false) }],
        renderHTML: ({ HTMLAttributes }: { HTMLAttributes: Attributes }) => ["div", deps.mergeAttributes({ class: "oriel-lead" }, HTMLAttributes), 0],
        addCommands: () => ({
            toggleLead:
                () =>
                ({ commands }: CommandProps) =>
                    commands.toggleWrap("lead"),
        }),
    });
}

/**
 * v5's `textColor` mark. The stored span carries the palette name (or a colour of its own) in
 * `data-color` and, as v5's does, the two shades in a style; the server regenerates that style from
 * the name when it displays the content, so a palette change restyles old content, and its belt
 * keeps only this exact shape. `palette` is read at render time, so a Closure palette that changes
 * is honoured without rebuilding the editor.
 */
export function createTextColor(deps: TailDependencies, palette: () => Record<string, TextColorEntry>): unknown {
    return deps.Mark.create({
        name: "textColor",
        parseHTML: () => [
            {
                tag: "span",
                getAttrs: (element: HTMLElement) =>
                    hasClass(element, "oriel-color", "color") && isStorableColorName(element.getAttribute("data-color") ?? "") ? null : false,
            },
        ],
        addAttributes: () => ({
            "data-color": {
                default: null,
                parseHTML: (element: HTMLElement) => element.getAttribute("data-color"),
                renderHTML: (attributes: Attributes) => (typeof attributes["data-color"] === "string" ? { "data-color": attributes["data-color"] } : {}),
            },
        }),
        renderHTML: ({ HTMLAttributes }: { HTMLAttributes: Attributes }) => {
            const name = typeof HTMLAttributes["data-color"] === "string" ? HTMLAttributes["data-color"] : undefined;
            const entry = name === undefined ? undefined : Object.hasOwn(palette(), name) ? palette()[name] : undefined;
            const light = entry?.color ?? cssColor(name);
            const style = light === undefined ? undefined : colorStyle(light, entry?.darkColor ?? light);

            return ["span", deps.mergeAttributes({ class: "oriel-color" }, name === undefined ? {} : { "data-color": name }, style === undefined ? {} : { style }), 0];
        },
        addCommands: () => ({
            // A name the belt would not carry is refused at the command, not left for the display
            // door to drop: the panel only offers palette keys and the picker's hex, but a command
            // is reachable from a plugin or a console.
            setTextColor:
                ({ color }: { color: string }) =>
                ({ commands }: CommandProps) =>
                    isStorableColorName(color) && commands.setMark("textColor", { "data-color": color }),
            unsetTextColor:
                () =>
                ({ commands }: CommandProps) =>
                    commands.unsetMark("textColor"),
        }),
    });
}

/**
 * v5's `grid` and `gridColumn` nodes: a column count, the breakpoint it collapses below, and a span
 * per column, stored as data attributes and drawn by the stylesheet. v5 also writes a style
 * (`--cols`, `grid-column`) from the same numbers; here the numbers alone travel, because the
 * stylesheet already holds a rule for each of the twelve, and a style is what the belt refuses.
 */
export function createGrid(deps: TailDependencies): { grid: unknown; gridColumn: unknown } {
    const grid = deps.Node.create({
        name: "grid",
        group: "block",
        content: "gridColumn+",
        defining: true,
        isolating: true,
        allowGapCursor: false,
        parseHTML: () => [{ tag: "div", getAttrs: (element: HTMLElement) => (hasClass(element, "oriel-grid", "grid-layout") ? null : false) }],
        addAttributes: () => ({
            "data-cols": {
                default: 2,
                parseHTML: (element: HTMLElement) => gridTrack(element.getAttribute("data-cols")) ?? 2,
            },
            "data-from-breakpoint": {
                default: "lg",
                parseHTML: (element: HTMLElement) => gridBreakpoint(element.getAttribute("data-from-breakpoint")) ?? "lg",
            },
        }),
        renderHTML: ({ HTMLAttributes }: { HTMLAttributes: Attributes }) => ["div", deps.mergeAttributes({ class: "oriel-grid" }, HTMLAttributes), 0],
        addCommands: () => ({
            // The spans and their sum are held to the twelve tracks the stylesheet defines, and an
            // unknown breakpoint falls back to v5's `lg`: a command is reachable without the panel.
            insertGrid:
                ({ columns = [1, 1], fromBreakpoint = "lg" }: { columns?: number[]; fromBreakpoint?: string } = {}) =>
                ({ commands }: CommandProps) => {
                    const spans = columns.map((span) => gridTrack(span));
                    const total = spans.reduce<number>((sum, span) => sum + (span ?? 0), 0);

                    if (spans.length === 0 || spans.some((span) => span === undefined) || gridTrack(total) === undefined) {
                        return false;
                    }

                    return commands.insertContent({
                        type: "grid",
                        attrs: { "data-cols": total, "data-from-breakpoint": gridBreakpoint(fromBreakpoint) ?? "lg" },
                        content: spans.map((span) => ({ type: "gridColumn", attrs: { "data-col-span": span }, content: [{ type: "paragraph" }] })),
                    });
                },
        }),
    });

    const gridColumn = deps.Node.create({
        name: "gridColumn",
        content: "block+",
        isolating: true,
        parseHTML: () => [{ tag: "div", getAttrs: (element: HTMLElement) => (hasClass(element, "oriel-grid-col", "grid-layout-col") ? null : false) }],
        addAttributes: () => ({
            "data-col-span": {
                default: 1,
                parseHTML: (element: HTMLElement) => gridTrack(element.getAttribute("data-col-span")) ?? 1,
            },
        }),
        renderHTML: ({ HTMLAttributes }: { HTMLAttributes: Attributes }) => ["div", deps.mergeAttributes({ class: "oriel-grid-col" }, HTMLAttributes), 0],
    });

    return { grid, gridColumn };
}

/**
 * The image's `width`, `height` and `alt` for a resize and an alt edit: numbers the belt would
 * keep, an alt cut to v5's thousand characters, and nothing that is a style. `dimension` rejects a
 * percentage or a unit as the server's belt does, so a stored `width="100%"` is dropped on an edit
 * rather than preserved into content the display door would strip.
 */
export function imageAttributes(): Record<string, unknown> {
    // A drag commits fractions (300.3333), which the editor rounds before the belt's table sees
    // them. A stored string is read as the belt reads it, so `1e3` is refused rather than
    // converted: converting first would keep what the display door drops.
    const whole = (value: unknown): number | undefined => {
        const checked = typeof value === "number" ? dimension(Math.round(value)) : typeof value === "string" ? dimension(value) : undefined;

        return checked === undefined ? undefined : dimension(Math.round(checked));
    };

    const sized = (name: "width" | "height") => ({
        default: null,
        parseHTML: (element: HTMLElement) => whole(element.getAttribute(name)) ?? null,
        renderHTML: (attributes: Attributes) => {
            const value = whole(attributes[name]);

            return value === undefined ? {} : { [name]: value };
        },
    });

    return {
        width: sized("width"),
        height: sized("height"),
        alt: {
            default: null,
            parseHTML: (element: HTMLElement) => clampAlt(element.getAttribute("alt")),
            renderHTML: (attributes: Attributes) => (typeof attributes.alt === "string" ? { alt: clampAlt(attributes.alt) } : {}),
        },
    };
}
