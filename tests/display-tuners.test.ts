import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { toast } from "vue-sonner";
import OrielTableCell from "@/components/table/OrielTableCell.vue";
import OrielTextEntry from "@/components/OrielTextEntry.vue";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { actionSizeClass, limitWords, overlapClass, ringClass, sizeClass, weightClass } from "@/lib/displayTuners";
import { installConsoleGuard } from "./console-guard";

// ADR-0049: the display tuners. The class lookups are LITERAL tables (an
// interpolated class does not survive the host's scan of the built dist), the
// copy button is the one shared clipboard mechanism, and the stacked image row
// paints by DOM order.

describe("the literal class tables", () => {
    const spies = installConsoleGuard();

    it("maps every weight in the wire vocabulary", () => {
        expect(
            ["thin", "extralight", "light", "normal", "medium", "semibold", "bold", "extrabold", "black"].map(
                weightClass,
            ),
        ).toEqual([
            "font-thin",
            "font-extralight",
            "font-light",
            "font-normal",
            "font-medium",
            "font-semibold",
            "font-bold",
            "font-extrabold",
            "font-black",
        ]);
    });

    it("maps md to text-base, since there is no text-md utility", () => {
        expect(["xs", "sm", "md", "lg"].map(sizeClass)).toEqual(["text-xs", "text-sm", "text-base", "text-lg"]);
    });

    // The tenth election's verdict 1: a SECOND size vocabulary for
    // action-shaped surfaces, which is v5's own factoring (Size has five cases,
    // TextSize four, verified at v5.8.1). The two tables agree on the four
    // shared steps and only the action table has the fifth.
    it("maps the five action sizes, agreeing with the display table on the four they share", () => {
        expect(["xs", "sm", "md", "lg", "xl"].map(actionSizeClass)).toEqual([
            "text-xs",
            "text-sm",
            "text-base",
            "text-lg",
            "text-xl",
        ]);

        expect(["xs", "sm", "md", "lg"].map(actionSizeClass)).toEqual(["xs", "sm", "md", "lg"].map(sizeClass));
    });

    // The half that keeps the vocabularies apart, and it is the divergence the
    // verdict refused rather than a tidiness assertion: widening the DISPLAY
    // table would let a display surface emit a size v5's own display
    // vocabulary does not have. Tolerantly ignored with a dev warning, per
    // ADR-0002, which is why the console guard sees one.
    it("refuses the fifth step on the display vocabulary", () => {
        expect(sizeClass("xl")).toBe("");
        expect(spies.warn).toHaveBeenCalledWith("[oriel] Ignoring an out-of-vocabulary size value:", "xl");
        spies.warn.mockClear();
    });

    // And the step BEYOND this vocabulary, which is real in v5 on a third enum
    // (IconSize carries 2xl). It is filed rather than ported, so it must be
    // ignored here rather than silently emitting a class the host cannot see.
    it("ignores 2xl on both vocabularies, the step IconSize has and neither of these does", () => {
        expect(actionSizeClass("2xl")).toBe("");
        expect(sizeClass("2xl")).toBe("");
        expect(spies.warn).toHaveBeenCalledTimes(2);
        spies.warn.mockClear();
    });

    it("maps the overlap and ring tiers, pinning the ring to the app surface", () => {
        expect([1, 2, 4, 8].map(overlapClass)).toEqual(["-space-x-1", "-space-x-2", "-space-x-4", "-space-x-8"]);
        expect([0, 1, 2, 4].map(ringClass)).toEqual([
            "ring-0",
            "ring-1 ring-background",
            "ring-2 ring-background",
            "ring-4 ring-background",
        ]);
    });

    it("emits nothing for an unset tuner", () => {
        expect([weightClass(undefined), sizeClass(undefined), overlapClass(undefined), ringClass(undefined)])
            .toEqual(["", "", "", ""]);
    });

    it("ignores an out-of-vocabulary value with a warning rather than minting a class", () => {
        expect(weightClass("heavy")).toBe("");
        expect(sizeClass("xxl")).toBe("");
        expect(overlapClass(9)).toBe("");
        expect(ringClass(3)).toBe("");
        expect(spies.warn).toHaveBeenCalledTimes(4);
        spies.warn.mockClear();
    });

    it("truncates to whole words, leaving a short value alone", () => {
        expect(limitWords("A long running platform migration effort", 3)).toBe("A long running…");
        expect(limitWords("Short brief", 3)).toBe("Short brief");
        expect(limitWords("Exactly three words", 3)).toBe("Exactly three words");
        expect(limitWords("untouched", undefined)).toBe("untouched");
    });
});

describe("OrielTableCell text tuners", () => {
    installConsoleGuard();

    function cell(column: Record<string, unknown>, value: unknown, extra: Record<string, unknown> = {}) {
        return mount(OrielTableCell, { props: { column: column as never, value, ...extra } });
    }

    it("applies the weight and size classes to the text", () => {
        const body = cell({ key: "name", weight: "semibold", size: "lg" }, "Atlas")
            .find('[data-slot="table-cell-text"]');

        expect(body.classes()).toContain("font-semibold");
        expect(body.classes()).toContain("text-lg");
    });

    it("carries the weight and size onto a badge cell too", () => {
        const badge = cell({ key: "role", badge: true, weight: "bold", size: "sm" }, "Owner")
            .find('[data-slot="badge"]');

        expect(badge.classes()).toContain("font-bold");
        expect(badge.classes()).toContain("text-sm");
    });

    it("truncates to N words in the renderer", () => {
        expect(cell({ key: "summary", words: 3 }, "A long running platform migration effort").text())
            .toBe("A long running…");
    });

    it("renders a leading icon that is decorative, not named", () => {
        const wrapper = cell({ key: "email", icon: "mail", iconColor: "gray" }, "atlas@example.com");
        const icon = wrapper.find("svg");

        expect(icon.exists()).toBe(true);
        expect(icon.attributes("aria-hidden")).toBe("true");
        // The icon colour resolves independently of the text colour.
        expect(icon.classes()).toContain("text-muted-foreground");
        expect(wrapper.find('[data-slot="table-cell-text"]').classes()).not.toContain("text-muted-foreground");
        // Leading: the icon precedes the text in DOM order.
        expect(wrapper.find('[data-slot="table-cell-text"]').element.firstElementChild?.tagName).toBe("svg");
    });

    it("puts the icon after the text for iconPosition after", () => {
        const body = cell({ key: "email", icon: "mail", iconPosition: "after" }, "atlas@example.com")
            .find('[data-slot="table-cell-text"]');

        expect(body.element.lastElementChild?.tagName).toBe("svg");
        expect(body.element.firstElementChild?.tagName).toBe("SPAN");
    });

    it("lets a per-record icon and icon colour override the column-wide ones", () => {
        const wrapper = cell(
            { key: "state", icon: "circle-x", iconColor: "gray" },
            { value: "Done", icon: "circle-check", iconColor: "success" },
        );

        expect(wrapper.find("svg").classes()).toContain("text-success");
        // The overriding icon is the one rendered, not merely recoloured.
        expect(wrapper.find("svg").classes().join(" ")).toContain("lucide-circle-check");
    });

    it("renders the server phrase verbatim for a since cell on first paint", () => {
        const wrapper = cell({ key: "created_at" }, { value: "2 hours ago", since: "2026-07-31T09:30:00+00:00" });

        expect(wrapper.text()).toBe("2 hours ago");

        wrapper.unmount();
    });
});

describe("OrielTableCell copyable text", () => {
    installConsoleGuard();

    function copyableCell(column: Record<string, unknown>, value: unknown) {
        return mount(OrielTableCell, {
            props: {
                column: column as never,
                value,
                copyLabel: "Copy :label",
                copyFailedLabel: "Could not copy to the clipboard.",
            },
        });
    }

    it("renders a real button named from the copy template", () => {
        const button = copyableCell({ key: "name", label: "Name", copyable: true }, "Atlas").find("button");

        expect(button.exists()).toBe(true);
        expect(button.attributes("type")).toBe("button");
        expect(button.attributes("aria-label")).toBe("Copy Name");
    });

    it("copies the RAW value, not the truncated display text", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal("navigator", { clipboard: { writeText } });

        const wrapper = copyableCell(
            { key: "summary", label: "Summary", copyable: true, words: 2 },
            "A long running platform migration effort",
        );

        expect(wrapper.text()).toBe("A long…");

        await wrapper.find("button").trigger("click");

        expect(writeText).toHaveBeenCalledWith("A long running platform migration effort");

        vi.unstubAllGlobals();
    });

    it("reports a clipboard that is unavailable rather than doing nothing", async () => {
        // The rule-6 case made visible: on plain http navigator.clipboard is
        // undefined, so the click can NEVER succeed, and neither Pest layer can
        // see that. A silent no-op would leave a user clicking forever.
        vi.stubGlobal("navigator", {});

        const spy = vi.spyOn(toast, "error").mockImplementation(() => "");
        const wrapper = copyableCell({ key: "name", label: "Name", copyable: true }, "Atlas");

        await wrapper.find("button").trigger("click");
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(spy).toHaveBeenCalledWith("Could not copy to the clipboard.");

        spy.mockRestore();
        vi.unstubAllGlobals();
    });

    it("announces the author's copyMessage on success, and the value without one", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal("navigator", { clipboard: { writeText } });

        const spy = vi.spyOn(toast, "success").mockImplementation(() => "");

        await copyableCell({ key: "name", label: "Name", copyable: true, copyMessage: "Name copied" }, "Atlas")
            .find("button")
            .trigger("click");
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(spy).toHaveBeenCalledWith("Name copied");

        await copyableCell({ key: "email", label: "Email", copyable: true }, "atlas@example.com")
            .find("button")
            .trigger("click");
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(spy).toHaveBeenLastCalledWith("atlas@example.com");

        spy.mockRestore();
        vi.unstubAllGlobals();
    });

    it("renders no button when the column is not copyable", () => {
        expect(copyableCell({ key: "name", label: "Name" }, "Atlas").find("button").exists()).toBe(false);
    });

    it("becomes the tooltip trigger itself rather than nesting inside one", () => {
        const wrapper = copyableCell({ key: "name", label: "Name", copyable: true, tooltip: "The full name" }, "Atlas");
        const trigger = wrapper.find('[data-slot="table-cell-tooltip"]');

        expect(trigger.element.tagName).toBe("BUTTON");
        expect(trigger.attributes("aria-label")).toBe("Copy Name");
        // Exactly one focus stop: no button inside the trigger span, no span
        // wrapping the button.
        expect(wrapper.findAll("button")).toHaveLength(1);
    });
});

describe("OrielTableCell stacked images", () => {
    installConsoleGuard();

    const column = {
        key: "avatars",
        type: "image",
        circular: true,
        size: "24px",
        stacked: true,
        overlap: 2,
        ring: 2,
    };

    function stack(cell: unknown) {
        return mount(OrielTableCell, { props: { column: column as never, value: cell } });
    }

    it("overlaps the row and rings each image with the app surface colour", () => {
        const wrapper = stack({
            images: [
                { value: "/a/ana.png", alt: "Member ana" },
                { value: "/a/ben.png", alt: "Member ben" },
            ],
        });

        const container = wrapper.find('[data-slot="table-image-stack"]');

        expect(container.classes()).toContain("-space-x-2");

        const images = wrapper.findAll("img");

        expect(images).toHaveLength(2);
        // DOM order is the paint order: no z-index, no reversal, which is what
        // v5 draws.
        expect(images[0]!.attributes("src")).toBe("/a/ana.png");
        expect(images[0]!.attributes("alt")).toBe("Member ana");
        expect(images[1]!.attributes("alt")).toBe("Member ben");
        expect(images[0]!.classes()).toContain("ring-2");
        expect(images[0]!.classes()).toContain("ring-background");
        // The size is a LENGTH on a style since 2026-09-16, not one of three
        // class tokens. 24px is what the retired `sm` drew (size-6).
        expect(images[0]!.attributes("style")).toContain("width: 24px");
        expect(images[0]!.attributes("style")).toContain("height: 24px");
        expect(images[0]!.classes()).toContain("rounded-full");
    });

    it("renders the overflow pill as the last sibling in the same row", () => {
        const wrapper = stack({
            images: [{ value: "/a/ana.png", alt: "Member ana" }],
            overflow: 2,
        });

        const container = wrapper.find('[data-slot="table-image-stack"]');
        const overflow = container.find('[data-slot="table-image-stack-overflow"]');

        expect(overflow.text()).toBe("+2");
        expect(container.element.lastElementChild).toBe(overflow.element);
        // It inherits the overlap by position and restates only the ring, so it
        // sits under the same treatment as the avatars it covers.
        expect(overflow.classes()).toContain("ring-2");
        expect(overflow.classes()).toContain("bg-muted");
    });

    it("draws no pill when nothing overflowed", () => {
        const wrapper = stack({ images: [{ value: "/a/ana.png", alt: "Member ana" }] });

        expect(wrapper.find('[data-slot="table-image-stack-overflow"]').exists()).toBe(false);
    });

    it("still renders a single-image cell as a plain img", () => {
        const wrapper = mount(OrielTableCell, {
            props: { column: { key: "logo", type: "image", size: "24px" }, value: { value: "/l.png", alt: "Logo" } },
        });

        expect(wrapper.find('[data-slot="table-image-stack"]').exists()).toBe(false);
        expect(wrapper.find("img").attributes("src")).toBe("/l.png");
    });
});

describe("OrielTextEntry tuners", () => {
    installConsoleGuard();

    it("declares the tuners so the renderer does not filter them off the wire", () => {
        const node: OrielNode = {
            type: "text-entry",
            props: {
                label: "Email",
                value: "atlas@example.com",
                weight: "semibold",
                size: "lg",
                icon: "mail",
                iconColor: "gray",
                copyable: true,
            },
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const body = wrapper.find('[data-slot="table-cell-text"]');

        expect(body.classes()).toContain("font-semibold");
        expect(body.classes()).toContain("text-lg");
        expect(wrapper.find("svg").exists()).toBe(true);
        // The entry has no column key, so its label names the copy trigger.
        expect(wrapper.find("button").attributes("aria-label")).toBe("Copy Email");
    });

    it("truncates an entry to N words", () => {
        const wrapper = mount(OrielTextEntry, {
            props: { label: "Summary", value: "A long running platform migration effort", words: 3 },
        });

        expect(wrapper.find('[data-slot="entry-value"]').text()).toBe("A long running…");
    });
});

describe("OrielRepeatableEntry grid and containment", () => {
    installConsoleGuard();

    function repeatable(props: Record<string, unknown>): OrielNode {
        return {
            type: "repeatable-entry",
            props: { label: "Checklist", ...props },
            children: [
                { type: "stack", children: [{ type: "text-entry", props: { label: "Step", value: "Draft" } }] },
                { type: "stack", children: [{ type: "text-entry", props: { label: "Step", value: "Review" } }] },
            ],
        };
    }

    function items(props: Record<string, unknown>) {
        return mount(OrielNodeRenderer, { props: { node: repeatable(props) } })
            .find('[data-slot="repeatable-entry-items"]');
    }

    /*
     * The absent-boolean trap: Vue coerces an ABSENT Boolean prop to false, not
     * undefined, so without withDefaults an unset `contained` would read as
     * false and silently invert the wire default. `contained` is TRUE unless the
     * wire says otherwise, so these two cases have to differ.
     */
    it("contains each item as a card when the wire says nothing at all", () => {
        const classes = items({}).classes();

        expect(classes).toContain("[&>*]:rounded-xl");
        expect(classes).toContain("[&>*]:border");
        expect(classes).toContain("[&>*]:p-4");
        expect(classes).toContain("grid");
    });

    it("contains each item as a card for an explicit contained true", () => {
        expect(items({ contained: true }).classes()).toContain("[&>*]:rounded-xl");
    });

    it("draws plain divided rows only for an explicit contained false", () => {
        const classes = items({ contained: false }).classes();

        expect(classes).not.toContain("[&>*]:rounded-xl");
        expect(classes).toContain("divide-y");
        expect(classes).toContain("flex-col");
    });

    it("lays the items out on n tracks, stacked below sm", () => {
        const classes = items({ grid: 2 }).classes();

        expect(classes).toContain("grid");
        expect(classes).toContain("grid-cols-1");
        expect(classes).toContain("sm:grid-cols-2");
    });

    it("grids uncontained items too, without the card treatment", () => {
        const classes = items({ grid: 3, contained: false }).classes();

        expect(classes).toContain("sm:grid-cols-3");
        expect(classes).not.toContain("[&>*]:rounded-xl");
        expect(classes).not.toContain("divide-y");
    });

    it("leaves the table presentation untouched", () => {
        const node = repeatable({ tableColumns: [{ label: "Step" }] });
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="repeatable-entry-table"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="repeatable-entry-items"]').classes()).not.toContain("[&>*]:rounded-xl");
    });
});

/**
 * THE RENDERER TRUTH ASSERTIONS for the five-surface size typing (2026-09-16).
 *
 * The core half refuses a size it cannot draw; this half is the other side of
 * the same claim, and it is the side that was actually lying. An icon cell drew
 * a hard-coded `size-4` and read the declared prop NOWHERE, so every one of the
 * six sizes painted identically and the prop was inert on both icon surfaces at
 * once. An image cell honoured three tokens and drew medium for everything else.
 *
 * So each assertion below compares TWO sizes against each other rather than
 * checking one against an expected class. A test that asserted `md` draws
 * `size-4` would have passed on the defect, because the defect drew `size-4` for
 * everything.
 */
describe("display size typing", () => {
    installConsoleGuard();

    function iconCell(size?: string) {
        return mount(OrielTableCell, {
            props: {
                column: { key: "ok", type: "icon", ...(size === undefined ? {} : { size }) } as never,
                value: { icon: "circle-check", label: "Yes" },
            },
        });
    }

    it("paints a different class for every one of the six icon sizes", () => {
        const painted = ["xs", "sm", "md", "lg", "xl", "2xl"].map((size) => {
            const svg = iconCell(size).find("svg");

            return svg.classes().find((entry) => entry.startsWith("size-")) ?? "(none)";
        });

        // Six declared sizes, six distinct painted sizes. Before the repair this
        // was ["size-4", "size-4", "size-4", "size-4", "size-4", "size-4"].
        expect(painted).toEqual(["size-3", "size-3.5", "size-4", "size-5", "size-6", "size-7"]);
        expect(new Set(painted).size).toBe(6);
    });

    it("keeps the icon cell's previous default when no size is declared", () => {
        // The one thing that must NOT move: an icon nobody sized still draws
        // exactly what it drew before, so the repair repaints only what an
        // author asked to change.
        expect(iconCell().find("svg").classes()).toContain("size-4");
    });

    it("paints an image at the length it was given rather than one of three steps", () => {
        const at = (size?: string) =>
            mount(OrielTableCell, {
                props: {
                    column: { key: "logo", type: "image", ...(size === undefined ? {} : { size }) } as never,
                    value: { value: "/l.png", alt: "Logo" },
                },
            })
                .find("img")
                .attributes("style") ?? "";

        // Three lengths the old three-token ternary could not tell apart: it
        // drew size-9 for all three.
        expect(at("18px")).toContain("width: 18px");
        expect(at("2.5rem")).toContain("width: 2.5rem");
        expect(at("60%")).toContain("width: 60%");

        // And v5's own default when the author declared none.
        expect(at()).toContain("width: 2.5rem");
    });
});
