import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import type { OrielNode } from "@/protocol";

describe("a text column's placeholder", () => {
    it("fills a null, an empty string and an empty list, and leaves 0 and false as values, as v5's blank() does", () => {
        const values: unknown[] = [null, "", [], 0, false];
        const node: OrielNode = {
            type: "table",
            props: {
                id: "posts",
                columns: [{ key: "notes", label: "Notes", placeholder: "No notes." }],
                rows: values.map((notes, index) => ({ _key: String(index), notes })),
            },
        };
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.findAll("tbody tr").map((row) => row.find('[data-slot="table-cell-placeholder"]').exists())).toEqual([true, true, true, false, false]);
    });

    it("paints the placeholder at foreground/75, which holds 4.5:1 on a row an author tints, where the muted token falls to 3.9", () => {
        const node: OrielNode = { type: "table", props: { id: "posts", columns: [{ key: "notes", label: "Notes", placeholder: "No notes." }], rows: [{ _key: "1", notes: null }] } };
        const classes = mount(OrielNodeRenderer, { props: { node } }).get('[data-slot="table-cell-placeholder"]').classes();

        expect(classes).toEqual(["text-foreground/75"]);
    });
});
