import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielTableCell from "@/components/table/OrielTableCell.vue";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

// ADR-0024 D2/D4/D5/D6: the table cell renderer. A cell is a scalar for a plain
// text column and a structured object when the column carries a per-record
// decoration or is a non text type; the column type drives the renderer and an
// unknown type falls back to text.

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

    it("rides a static tooltip on the native title", () => {
        expect(cell({ key: "n", tooltip: "Hi" }, "x").find("span").attributes("title")).toBe("Hi");
    });

    it("rides a per-record tooltip from the structured cell", () => {
        const wrapper = cell({ key: "n" }, { value: "x", tooltip: "full text" });

        expect(wrapper.find("span").attributes("title")).toBe("full text");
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

        expect(classes).toContain("text-right");
        expect(classes).toContain("whitespace-normal");
    });
});
