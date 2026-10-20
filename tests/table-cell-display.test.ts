import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielTableCell from "@/components/table/OrielTableCell.vue";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { alignWrapClasses } from "@/lib/entryDisplay";
import { installConsoleGuard } from "./console-guard";

// The table cell renderer. A cell is a scalar for a plain text column and a structured object when
// the column carries a per-record decoration or is a non-text type; the column type drives the
// renderer, and an unknown type falls back to text.

describe("OrielTableCell", () => {
    const spies = installConsoleGuard();

    type Col = {
        key: string;
        label?: string;
        type?: string;
        align?: string;
        wrap?: boolean;
        limit?: number;
        badge?: boolean;
        color?: string;
        tooltip?: string;
        circular?: boolean;
        size?: string;
    };

    function cell(column: Col, value: unknown) {
        return mount(OrielTableCell, { props: { column, value } });
    }

    it("renders a scalar text value", () => {
        expect(cell({ key: "name" }, "Ada Lovelace").text()).toBe("Ada Lovelace");
    });

    it("renders blank for a missing value", () => {
        expect(cell({ key: "name" }, null).text()).toBe("");
    });

    it("truncates a text value to the column limit with an ellipsis", () => {
        const wrapper = cell({ key: "email", limit: 10 }, "someone.long@example.com");

        expect(wrapper.text()).toBe("someone.lo…");
    });

    it("does not truncate a value within the limit", () => {
        expect(cell({ key: "email", limit: 30 }, "ada@example.com").text()).toBe("ada@example.com");
    });

    it("renders a badge column value in a badge", () => {
        const wrapper = cell({ key: "role", badge: true }, "Member");

        expect(wrapper.find('[data-slot="badge"]').exists()).toBe(true);
        expect(wrapper.text()).toBe("Member");
    });

    it("renders a structured badge cell with a per-record color", () => {
        const wrapper = cell({ key: "role", badge: true }, { value: "Owner", color: "success" });

        const badge = wrapper.find('[data-slot="badge"]');
        expect(badge.exists()).toBe(true);
        expect(badge.text()).toBe("Owner");
        expect(badge.classes().join(" ")).toContain("bg-success");
    });

    it("applies a text color class from a structured cell color", () => {
        const wrapper = cell({ key: "role" }, { value: "Member", color: "danger" });

        expect(wrapper.find("span").classes()).toContain("text-destructive");
    });

    // The vendored reka tooltip, not a native `title`: a title attribute is unreachable by
    // keyboard and announced inconsistently, so the trigger is focusable and the content is wired
    // by aria-describedby.
    it("renders a static tooltip on a focusable, non-button trigger", () => {
        const trigger = cell({ key: "n", tooltip: "Hi" }, "x").find('[data-slot="table-cell-tooltip"]');

        expect(trigger.exists()).toBe(true);
        expect(trigger.element.tagName).toBe("SPAN");
        expect(trigger.attributes("tabindex")).toBe("0");
        // The attribute it replaces is gone, not merely duplicated.
        expect(trigger.attributes("title")).toBeUndefined();
    });

    it("rides a per-record tooltip from the structured cell", async () => {
        const wrapper = cell({ key: "n" }, { value: "x", tooltip: "full text" });
        const trigger = wrapper.find('[data-slot="table-cell-tooltip"]');

        expect(trigger.attributes("aria-describedby")).toBeUndefined();

        await trigger.trigger("focus");
        await new Promise((resolve) => setTimeout(resolve, 0));

        expect(document.body.querySelector('[data-slot="tooltip-content"]')?.textContent).toContain("full text");

        // The description is associated: resolving the trigger's aria-describedby must land on an
        // element carrying the text (reka puts that id on the screen-reader copy inside the
        // portalled content).
        const describedBy = trigger.attributes("aria-describedby") ?? "";

        expect(describedBy).not.toBe("");
        expect(document.getElementById(describedBy)?.textContent).toBe("full text");

        wrapper.unmount();
    });

    describe("a tooltip on a non-text cell", () => {
        it("wraps an icon cell in a focusable tooltip trigger", () => {
            const trigger = cell({ key: "ok", type: "icon", tooltip: "Subscribed" }, { icon: "circle-check", label: "Yes" }).get('[data-slot="table-cell-tooltip"]');

            expect(trigger.attributes("tabindex")).toBe("0");
            expect(trigger.find("svg").exists()).toBe(true);
            expect(trigger.find(".sr-only").text()).toBe("Yes");
        });

        it("wraps a single image in the trigger, from a per-record tooltip", () => {
            const trigger = cell({ key: "avatar", type: "image" }, { value: "/a.png", alt: "Ada", tooltip: "Ada Lovelace" }).get('[data-slot="table-cell-tooltip"]');

            expect(trigger.get("img").attributes("src")).toBe("/a.png");
        });

        it("wraps a stacked image row in the trigger", () => {
            const trigger = cell({ key: "team", type: "image", tooltip: "Team" }, { images: [{ value: "/a.png", alt: "Ada" }] }).get('[data-slot="table-cell-tooltip"]');

            expect(trigger.find('[data-slot="table-image-stack"]').exists()).toBe(true);
        });

        it("wraps a colour swatch in the trigger", () => {
            const trigger = cell({ key: "brand", type: "color", tooltip: "Brand" }, { value: "#22c55e", label: "Green" }).get('[data-slot="table-cell-tooltip"]');

            expect(trigger.find('[data-slot="table-color"]').exists()).toBe(true);
        });

        it("keeps a copyable swatch's trigger out of the tab order, since the swatch is already a button", () => {
            const trigger = mount(OrielTableCell, {
                props: { column: { key: "brand", type: "color", tooltip: "Brand", copyable: true }, value: { value: "#22c55e", label: "Green" } },
            }).get('[data-slot="table-cell-tooltip"]');

            expect(trigger.attributes("tabindex")).toBeUndefined();
            expect(trigger.find('button[data-slot="table-color-copy"]').exists()).toBe(true);
        });

        it("adds no trigger to a non-text cell without a tooltip, which is the positive control's twin", () => {
            expect(cell({ key: "ok", type: "icon" }, { icon: "circle-check", label: "Yes" }).find('[data-slot="table-cell-tooltip"]').exists()).toBe(false);
        });
    });

    it("renders no tooltip trigger when the column declares none", () => {
        expect(cell({ key: "n" }, "x").find('[data-slot="table-cell-tooltip"]').exists()).toBe(false);
    });

    it("renders a boolean icon cell with the icon and an sr-only label", () => {
        const wrapper = cell({ key: "subscribed", type: "icon" }, {
            icon: "circle-check",
            color: "success",
            label: "Yes",
        });

        expect(wrapper.find("svg").exists()).toBe(true);
        expect(wrapper.find(".sr-only").text()).toBe("Yes");
    });

    it("renders no icon but keeps the sr-only label for an unknown icon name", () => {
        const wrapper = cell({ key: "s", type: "icon" }, { icon: "not-registered", label: "No" });

        expect(wrapper.find("svg").exists()).toBe(false);
        expect(wrapper.find(".sr-only").text()).toBe("No");
        expect(spies.warn).toHaveBeenCalledWith(expect.stringContaining('Unknown icon "not-registered"'));
        spies.warn.mockClear();
    });

    it("renders an image cell with src, required alt, and a circular class", () => {
        const wrapper = cell({ key: "avatar", type: "image", circular: true }, {
            value: "/ada.png",
            alt: "Ada Lovelace",
        });

        const img = wrapper.find("img");
        expect(img.attributes("src")).toBe("/ada.png");
        expect(img.attributes("alt")).toBe("Ada Lovelace");
        expect(img.classes()).toContain("rounded-full");
    });

    it("falls back to text rendering and warns for an unknown column type", () => {
        const wrapper = cell({ key: "n", type: "sparkline" }, "42");

        expect(wrapper.text()).toBe("42");
        expect(spies.warn).toHaveBeenCalledWith(expect.stringContaining('Unknown column type "sparkline"'));
        spies.warn.mockClear();
    });
});

describe("OrielTable column alignment and wrap", () => {
    installConsoleGuard();

    it("applies alignment and wrap classes to the cell element", () => {
        const node: OrielNode = {
            type: "table",
            props: {
                id: "t",
                columns: [{ key: "amount", label: "Amount", align: "end", wrap: true }],
                rows: [{ _key: "1", amount: "42" }],
            },
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const classes = wrapper.find('[data-slot="table-cell"]').classes();

        expect(classes).toContain("text-end");
        expect(classes).not.toContain("text-right");
        expect(classes).toContain("whitespace-normal");
    });

    // v5 aligns with the logical `text-end`, so an end column sits on the left in a right-to-left
    // page. The physical `text-right` would hold it on the right.
    it("aligns the actions header, an entry and a centred column logically", () => {
        const node: OrielNode = {
            type: "table",
            props: {
                id: "t",
                columns: [{ key: "amount", label: "Amount", align: "center" }],
                rows: [{ _key: "1", amount: "42" }],
                recordActions: [{ type: "action", props: { label: "View", url: "/x/{key}" } }],
            },
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.get("[data-oriel-actions-header]").classes()).toContain("text-end");
        expect(wrapper.get('[data-slot="table-cell"]').classes()).toContain("text-center");
        expect(alignWrapClasses("end")).toEqual(["text-end"]);
        expect(alignWrapClasses("center")).toEqual(["text-center"]);
    });
});
