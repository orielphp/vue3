import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielTextarea from "@/components/OrielTextarea.vue";

const base = { name: "summary", label: "Summary" };

describe("an autosize textarea holds its rows() height", () => {
    it("sets a min-height of rows lines plus the padding and border under autosize", () => {
        const wrapper = mount(OrielTextarea, { props: { ...base, rows: 3, autosize: true } });

        expect(wrapper.find("textarea").element.style.minHeight).toBe("calc(3lh + 1rem + 2px)");
    });

    it("sets no min-height when rows is given without autosize", () => {
        const wrapper = mount(OrielTextarea, { props: { ...base, rows: 3 } });

        expect(wrapper.find("textarea").attributes("style")).toBeUndefined();
    });

    it("sets no min-height when autosize is given without rows", () => {
        const wrapper = mount(OrielTextarea, { props: { ...base, autosize: true } });

        expect(wrapper.find("textarea").attributes("style")).toBeUndefined();
    });
});
