import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit }, usePage: () => ({ props: {} }) }));

import OrielTable from "@/components/OrielTable.vue";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

/**
 * `extraImgAttributes`, the author's raw bag for the <img> itself. It is not the cell's bag and not
 * the entry wrapper's, so every reach below carries its opposite on the sibling element.
 */

enableAutoUnmount(afterEach);
installConsoleGuard();

const PAGINATION = { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10] };
const BAG = { "data-testid": "avatar-img", onerror: "void 0", class: "author-class", style: "outline: 2px solid red" };

function table(column: Record<string, unknown>, value: unknown) {
    return mount(OrielTable, {
        attachTo: document.body,
        props: {
            id: "people",
            columns: [{ key: "avatar", label: "Avatar", type: "image", ...column }, { key: "name", label: "Name" }],
            rows: [{ _key: "1", avatar: value, name: "Ada" }],
            pagination: PAGINATION,
        },
    });
}

describe("an image column's bag", () => {
    it("reaches the <img> as written, the class and style layered on the renderer's own", () => {
        const wrapper = table(
            { circular: true, extraImgAttributes: BAG, extraCellAttributes: { "data-testid": "avatar-cell" } },
            { value: "/ada.png", alt: "Ada Lovelace" },
        );
        const img = wrapper.find("img");

        expect(img.attributes("data-testid")).toBe("avatar-img");
        expect(img.attributes("onerror")).toBe("void 0");
        expect(img.attributes("style")).toContain("outline");
        expect(img.classes()).toEqual(expect.arrayContaining(["author-class", "rounded-full"]));
        expect(img.attributes("src")).toBe("/ada.png");

        // POSITIVE CONTROL for the separation: the cell wears its own bag, and the image's does not
        // leak there.
        expect(wrapper.find('td[data-testid="avatar-cell"]').exists()).toBe(true);
        expect(wrapper.find("td").attributes("onerror")).toBeUndefined();
        expect(wrapper.find('td [data-testid="avatar-cell"]').exists()).toBe(false);
    });

    it("lets the author's key beat the renderer's own, src and alt included", () => {
        const wrapper = table({ extraImgAttributes: { alt: "", src: "/other.png", loading: "lazy" } }, { value: "/ada.png", alt: "Ada" });
        const img = wrapper.find("img");

        expect(img.attributes("src")).toBe("/other.png");
        expect(img.attributes("alt")).toBe("");
        expect(img.attributes("loading")).toBe("lazy");
    });

    it("binds every image of a stack and not the overflow pill", () => {
        const wrapper = table(
            { stacked: true, overlap: 2, ring: 2, extraImgAttributes: { "data-testid": "stack-img" } },
            { images: [{ value: "/a.png", alt: "A" }, { value: "/b.png", alt: "B" }], overflow: 3 },
        );
        const imgs = wrapper.findAll("img");

        expect(imgs).toHaveLength(2);
        expect(imgs.map((img) => img.attributes("data-testid"))).toEqual(["stack-img", "stack-img"]);
        expect(wrapper.find('[data-slot="table-image-stack-overflow"]').attributes("data-testid")).toBeUndefined();
        expect(wrapper.find('[data-slot="table-image-stack"]').attributes("data-testid")).toBeUndefined();
    });

    it("draws no bag on a column that set none", () => {
        const wrapper = table({}, { value: "/ada.png", alt: "Ada" });

        expect(wrapper.find("img").attributes("data-testid")).toBeUndefined();
        expect(wrapper.find("img").attributes("onerror")).toBeUndefined();
    });
});

describe("an image entry's bag", () => {
    it("reaches the <img> and not the entry wrapper, which keeps its own bag", () => {
        const node: OrielNode = {
            type: "image-entry",
            props: {
                label: "Avatar",
                value: { value: "/ada.png", alt: "Ada Lovelace" },
                extraImgAttributes: { "data-testid": "entry-img", onerror: "void 0" },
                extraEntryWrapperAttributes: { "data-testid": "entry-wrapper" },
            },
        };
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find("img").attributes("data-testid")).toBe("entry-img");
        expect(wrapper.find("img").attributes("onerror")).toBe("void 0");
        expect(wrapper.find('[data-slot="entry"]').attributes("data-testid")).toBe("entry-wrapper");
        expect(wrapper.find('[data-slot="entry"]').attributes("onerror")).toBeUndefined();
    });
});

// A list's thumbnails mostly sit below the fold, so a table image loads lazily and decodes off the
// main thread; an entry or a bare image may be the page's largest paint, so it stays eager.
describe("image loading hints", () => {
    it("loads a table image lazily and decodes it asynchronously, stacked images too", () => {
        expect(table({}, { value: "/ada.png", alt: "Ada" }).find("img").attributes()).toMatchObject({ loading: "lazy", decoding: "async" });

        const stack = table({ stacked: true }, { images: [{ value: "/a.png", alt: "A" }], overflow: 0 }).find("img");
        expect(stack.attributes()).toMatchObject({ loading: "lazy", decoding: "async" });
    });

    it("lets the author's bag make a table image eager", () => {
        expect(table({ extraImgAttributes: { loading: "eager", fetchpriority: "high" } }, { value: "/ada.png", alt: "Ada" }).find("img").attributes()).toMatchObject({ loading: "eager", fetchpriority: "high" });
    });

    it("keeps an entry image and a bare image eager, decoding asynchronously", () => {
        const entry = mount(OrielNodeRenderer, { props: { node: { type: "image-entry", props: { label: "Cover", value: { value: "/c.png", alt: "Cover" } } } } }).find("img");
        const bare = mount(OrielNodeRenderer, { props: { node: { type: "image", props: { url: "/b.png", alt: "Banner" } } } }).find("img");

        for (const img of [entry, bare]) {
            expect(img.attributes("loading")).toBeUndefined();
            expect(img.attributes("decoding")).toBe("async");
        }
    });
});
