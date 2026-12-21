import { mount } from "@vue/test-utils";
import { readFileSync } from "node:fs";
import { injectConfigProviderContext } from "reka-ui";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defineComponent, h } from "vue";
import OrielTablePagination from "@/components/table/OrielTablePagination.vue";
import { isRtl, provideDirection } from "@/composables/orielDirection";
import { modalWidthClass } from "@/lib/modalWidth";

beforeEach(() => {
    document.documentElement.dir = "rtl";
});

afterEach(() => {
    document.documentElement.removeAttribute("dir");
});

describe("page content on a right to left page", () => {
    it("gives reka the page's direction from any tree root, once", () => {
        let seen: string | undefined;
        const Probe = defineComponent({
            setup() {
                seen = injectConfigProviderContext(null)?.dir?.value;

                return () => h("i");
            },
        });
        const Root = defineComponent({
            setup() {
                provideDirection();

                return () => h(Probe);
            },
        });

        const wrapper = mount(Root);

        expect(seen).toBe("rtl");
        expect(wrapper.element.tagName).toBe("I");
    });

    it("leaves an outer provider's value alone", () => {
        let seen: string | undefined;
        const Probe = defineComponent({
            setup() {
                provideDirection();
                seen = injectConfigProviderContext(null)?.dir?.value;

                return () => h("i");
            },
        });
        const Outer = defineComponent({
            setup() {
                provideDirection();

                return () => h(Probe);
            },
        });

        mount(Outer);

        expect(seen).toBe("rtl");
    });

    it("reads the computed direction for key handlers", () => {
        expect(isRtl()).toBe(true);
        document.documentElement.dir = "ltr";
        expect(isRtl()).toBe(false);
    });

    it("marks every pagination arrow to mirror", () => {
        const tr = (_key: string, fallback: string) => fallback;
        const arrows = (pagination: object) =>
            mount(OrielTablePagination, { props: { pagination, onPage: () => {}, onPerPage: () => {}, tr } as never })
                .findAll("svg")
                .filter((icon) => /chevron/.test(icon.classes().join(" ")));

        const numbered = arrows({ page: 2, total: 100, perPage: 10, lastPage: 10, extremeLinks: true });
        const simple = arrows({ perPage: 10, hasMorePages: true, page: 2 });

        expect(numbered).toHaveLength(4);
        expect(simple.length).toBeGreaterThanOrEqual(2);
        expect([...numbered, ...simple].every((icon) => icon.classes().includes("rtl:rotate-180"))).toBe(true);
    });

    it("keeps one right to left rule in the stylesheet, for the switch thumb the migration leaves physical", () => {
        const css = readFileSync("styles/oriel.css", "utf8");

        expect(css).toContain('[dir="rtl"] [data-slot="switch-thumb"]');
        expect(css).not.toContain("cn-rtl-flip");
    });

    it("sizes a slide-over from either side", () => {
        expect(modalWidthClass("lg", true)).toBe("data-[side=right]:sm:max-w-lg data-[side=left]:sm:max-w-lg");
    });
});
