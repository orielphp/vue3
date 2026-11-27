import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielTableCell from "@/components/table/OrielTableCell.vue";
import OrielImageEntry from "@/components/OrielImageEntry.vue";
import { imageLengthStyle } from "@/lib/displayTuners";
import { installConsoleGuard } from "./console-guard";

// An image column carries `size` when both axes share a length, and imageWidth and imageHeight when
// they differ. The cell draws each declared axis, and an undeclared width is automatic.

const spies = installConsoleGuard();

const IMAGE = { value: "/a.png", alt: "Ada" };

function style(column: Record<string, unknown>): string {
    return mount(OrielTableCell, { props: { column: { key: "photo", type: "image", ...column }, value: IMAGE } })
        .get("img")
        .attributes("style") ?? "";
}

describe("image cell axes", () => {
    it("keeps the shared size on both axes, as before", () => {
        expect(style({ size: "3rem" })).toContain("width: 3rem");
        expect(style({ size: "3rem" })).toContain("height: 3rem");
    });

    it("keeps the square default when nothing is declared", () => {
        expect(imageLengthStyle(undefined)).toEqual({ width: "2.5rem", height: "2.5rem" });
        expect(imageLengthStyle(undefined, true)).toEqual({ width: "2rem", height: "2rem" });
    });

    it("draws a declared width and height independently", () => {
        const drawn = style({ imageWidth: "12rem", imageHeight: "4rem" });

        expect(drawn).toContain("width: 12rem");
        expect(drawn).toContain("height: 4rem");
    });

    it("takes the default height beside a lone width", () => {
        const drawn = style({ imageWidth: "12rem" });

        expect(drawn).toContain("width: 12rem");
        expect(drawn).toContain("height: 2.5rem");
    });

    it("leaves the width automatic beside a lone height, and square on a circular image", () => {
        expect(style({ imageHeight: "4rem" })).not.toContain("width");
        expect(style({ imageHeight: "4rem" })).toContain("height: 4rem");
        expect(style({ imageHeight: "4rem", circular: true })).toContain("width: 4rem");
    });

    it("ignores an axis that is not a CSS length and warns, rather than emitting a broken style", () => {
        const drawn = style({ imageWidth: "wide", imageHeight: "4rem" });

        expect(drawn).not.toContain("wide");
        expect(drawn).toContain("height: 4rem");
        expect(spies.warn).toHaveBeenCalledWith(expect.stringContaining("image size"), "wide");
        spies.warn.mockClear();
    });

    it("applies the axes to every image of a stack and its overflow pill", () => {
        const wrapper = mount(OrielTableCell, {
            props: {
                column: { key: "team", type: "image", stacked: true, imageWidth: "5rem", imageHeight: "3rem" },
                value: { images: [{ value: "/a.png", alt: "A" }, { value: "/b.png", alt: "B" }], overflow: 2 },
            },
        });

        const drawn = [...wrapper.findAll("img"), wrapper.get('[data-slot="table-image-stack-overflow"]')].map((node) => node.attributes("style") ?? "");

        expect(drawn).toHaveLength(3);

        for (const entry of drawn) {
            expect(entry).toContain("width: 5rem");
            expect(entry).toContain("height: 3rem");
        }
    });
});

describe("an image entry's default size", () => {
    // v5's ImageEntry draws 8rem high (2.5rem stacked) with an automatic width unless circular or
    // square (ImageEntry::toEmbeddedHtml()); its column keeps 2.5rem (2rem stacked).
    function entryStyle(props: Record<string, unknown> = {}): string {
        return mount(OrielImageEntry, { props: { label: "Photo", value: IMAGE, ...props } }).get("img").attributes("style") ?? "";
    }

    it("draws 8rem high with an automatic width", () => {
        expect(entryStyle()).toContain("height: 8rem");
        expect(entryStyle()).not.toContain("width");
    });

    it("draws 8rem square when circular", () => {
        expect(entryStyle({ circular: true })).toContain("width: 8rem");
        expect(entryStyle({ circular: true })).toContain("height: 8rem");
    });

    it("keeps an author's size, and the column's own default (positive controls)", () => {
        expect(entryStyle({ size: "3rem" })).toContain("height: 3rem");
        expect(style({})).toContain("height: 2.5rem");
        expect(style({})).toContain("width: 2.5rem");
    });
});
