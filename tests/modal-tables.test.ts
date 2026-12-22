import { describe, expect, it } from "vitest";
import { graftLiveTables } from "@/lib/modalTables";
import type { OrielNode } from "@/protocol";

const table = (rows?: unknown[]): OrielNode => ({ type: "table", props: { id: "picker", ...(rows === undefined ? { withheld: "load" } : { rows }) } });
const pickerContent = (node: OrielNode): OrielNode | undefined => node.children?.[0]?.slots?.["select-action"]?.[0]?.slots?.["modal-content"]?.[0];
const modal = (inner: OrielNode): OrielNode => ({
    type: "action",
    children: [{ type: "select", props: { name: "project" }, slots: { "select-action": [{ type: "action", slots: { "modal-content": [inner] } }] } }],
});

describe("graftLiveTables", () => {
    it("swaps a withheld table inside a picker slot for the page's current one", () => {
        const opened = modal(table());
        const live = table([{ _key: "1" }]);
        const grafted = graftLiveTables(opened, [{ type: "stack", children: [live] }]);

        expect(pickerContent(grafted)).toBe(live);
        // The snapshot the modal opened from is not touched.
        expect(pickerContent(opened)?.props?.withheld).toBe("load");
    });

    it("answers the same node when no table of the page matches, so nothing watching it wakes", () => {
        const opened = modal(table());

        expect(graftLiveTables(opened, [undefined, [{ type: "text" }]])).toBe(opened);
        expect(graftLiveTables(opened, [{ type: "table", props: { id: "another" } }])).toBe(opened);
    });

    it("answers the same node when the table it holds is the page's own", () => {
        const shared = table([{ _key: "1" }]);
        const opened = modal(shared);

        expect(graftLiveTables(opened, [shared])).toBe(opened);
    });

    it("finds a table the page holds under a table's header actions, not under children or slots", () => {
        const live = table([{ _key: "1" }]);
        const page: OrielNode = { type: "table", props: { id: "outer", headerActions: [modal(live)] } };

        expect(pickerContent(graftLiveTables(modal(table()), [page]))).toBe(live);
    });
});
