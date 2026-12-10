import type { Component, VNodeChild } from "vue";
import { h } from "vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { Skeleton } from "@/components/ui/skeleton";
import { frameProps, type OrielFieldProps } from "@/lib/fieldProps";
import type { OrielLazyPlaceholder } from "@/lib/lazyComponent";
import { richToolbarGroups } from "@/lib/richToolbarGroups";
import type { OrielNode } from "@/protocol";

/*
 * What an on demand field draws while its chunk is in flight: the field's own frame (label, hint,
 * helper text and the extra content slots, from the same props) around a control box of the final
 * control's height, so nothing around it moves when the field lands. The box is aria-hidden and
 * busy; the label is the real one.
 */
function frame(node: OrielNode, control: () => VNodeChild): VNodeChild {
    // The wire props are unknown-typed; the frame reads them as the field adapters do.
    const props = { ...node.props, node } as OrielFieldProps & { node: OrielNode };

    return h(
        OrielFieldFrame as Component,
        { ...frameProps(props), labelFor: false, "data-oriel-lazy": node.type },
        { control },
    );
}

const busy = { "aria-hidden": "true", "aria-busy": "true", "data-slot": "oriel-lazy-control" } as const;

/** A one line control: the date, time and colour inputs and the calendar trigger are all `h-8`; a taller control passes its own height. */
export function lineFieldPlaceholder(height = "h-8"): OrielLazyPlaceholder {
    return (node) => frame(node, () => h(Skeleton, { ...busy, class: `${height} w-full rounded-md` }));
}

/**
 * A container field (a repeater, a builder, a fused group): the field's frame around its items,
 * each of which draws its own placeholder, so the field keeps its label and its rows keep their
 * lines. With `framed` false it is the item itself, a column of its children.
 */
export function containerPlaceholder(framed = false): OrielLazyPlaceholder {
    return (node, children) =>
        framed
            ? frame(node, () => h("div", { class: "flex flex-col gap-4", "data-slot": "oriel-lazy-container", "aria-busy": "true" }, children()))
            : h("div", { class: "flex flex-col gap-4", "data-slot": "oriel-lazy-container", "aria-busy": "true" }, children());
}

/** A form: its children drawing their own placeholders in the form's column, above a submit button's box. */
export function formPlaceholder(): OrielLazyPlaceholder {
    return (node, children) =>
        h("div", { class: "flex flex-col gap-4", "data-slot": "oriel-lazy-container", "aria-busy": "true" }, [
            children(),
            node.props?.hideSubmitAction === true ? null : h(Skeleton, { ...busy, class: "h-8 w-20 rounded-md" }),
        ]);
}

/**
 * A table, drawn as the rows the table itself draws while it loads (a bar per column, at most five
 * rows) in a bordered box, so the page below keeps its place. The table's own state is not here:
 * the box knows only the wire's column and page size.
 */
export function tablePlaceholder(): OrielLazyPlaceholder {
    return (node) => {
        const props = node.props ?? {};
        const columns = Math.min(Array.isArray(props.columns) ? Math.max(props.columns.length, 1) : 3, 8);
        const perPage = (props.pagination as { perPage?: unknown } | undefined)?.perPage;
        const rows = typeof perPage === "number" ? Math.min(perPage, 5) : 5;

        return h(
            "div",
            { class: "flex flex-col gap-4 rounded-xl border p-4", "aria-busy": "true", "data-slot": "oriel-lazy-table" },
            Array.from({ length: rows }, (_, row) =>
                h("div", { key: row, class: "flex gap-4", "aria-hidden": "true" }, Array.from({ length: columns }, (_, column) => h(Skeleton, { key: column, class: "h-4 flex-1" }))),
            ),
        );
    };
}

/**
 * The empty rule builder: its empty note's line over its row of small add buttons, a field gap
 * apart. Its rules arrive with it, and it mostly sits in a closed filter panel.
 */
export function ruleBuilderPlaceholder(): OrielLazyPlaceholder {
    return (node) =>
        frame(node, () =>
            h("div", { ...busy, class: "flex flex-col gap-2" }, [h(Skeleton, { class: "h-5 w-full rounded-md" }), h(Skeleton, { class: "h-7 w-48 rounded-md" })]),
        );
}

/**
 * The rich editor's toolbar, button for button in its own classes so it wraps to the same rows at
 * any width, over the editor's 10rem minimum surface.
 */
export function richEditorPlaceholder(): OrielLazyPlaceholder {
    return (node) => {
        const props = node.props ?? {};
        const groups = richToolbarGroups(
            props.toolbarButtons as string[][] | undefined,
            typeof props.fileAttachmentsUrl === "string",
            Object.keys((props.mergeTags as Record<string, string> | undefined) ?? {}).length > 0,
        );

        return frame(node, () =>
            h("div", { ...busy, class: "oriel-rich-field relative flex flex-col" }, [
                groups.length === 0
                    ? null
                    : h(
                        "div",
                        { class: "flex flex-wrap items-center gap-0.5 rounded-t-md border border-b-0 border-input bg-muted/40 px-1.5 py-1.5" },
                        groups.flatMap((group, index) => [
                            index > 0 ? h("span", { class: "mx-0.5 h-5 w-px shrink-0 bg-border" }) : null,
                            ...group.map(() => h("span", { class: "size-7" })),
                        ]),
                    ),
                h("div", { class: "oriel-rich-editor rounded-b-md border border-input" }, [h("div", { class: "oriel-prose min-h-40 px-3 py-2" })]),
            ]),
        );
    };
}
