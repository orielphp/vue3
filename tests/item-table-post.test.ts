import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, expect, it, vi } from "vitest";
import { nextTick } from "vue";

/**
 * A ModalTableSelect whose node names `tablePost` holds no table: each opening, and each sort,
 * search or page of the table, posts the field's path and the form state, and draws the answer.
 */
const hoisted = vi.hoisted(() => ({
    get: vi.fn(),
    sent: [] as Array<{ method: string; url: string; data: Record<string, unknown>; answer: (body: unknown, status?: number) => void }>,
    error: vi.fn(),
}));

vi.mock("vue-sonner", () => ({ toast: { error: hoisted.error } }));
vi.mock("@inertiajs/vue3", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@inertiajs/vue3")>()),
    router: { get: hoisted.get, reload: vi.fn(), on: () => () => undefined },
    usePage: () => ({ props: {} }),
    http: {
        getClient: () => ({
            request: ({ url, method, data }: { url: string; method: string; data: string }) =>
                new Promise((resolve, reject) => {
                    hoisted.sent.push({
                        url,
                        method,
                        data: JSON.parse(data) as Record<string, unknown>,
                        answer: (body, status = 200) => {
                            const response = { status, data: JSON.stringify(body), headers: {} };

                            status < 400 ? resolve(response) : reject({ response });
                        },
                    });
                }),
        }),
    },
}));

import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import OrielTableSelect from "@/components/select/OrielTableSelect.vue";
import type { OrielNode } from "@/protocol";
import { describeWithFixtures, loadFixture } from "./fixtures";
import { makeStubFormContext, withForm } from "./oriel-form-context";

const select = (index: string): OrielNode => ({
    type: "select",
    props: { name: `lines.${index}.project_id`, label: "Project", tablePost: "/o/lines.%2A.project_id?action=plan" },
    slots: { "select-action": [{ type: "action", props: { label: "Select", modal: { heading: "Project" } }, slots: { "modal-content": [{ type: "text", props: { content: "" } }] } }] },
});
const item = (index: string): OrielNode => ({ type: "repeater-item", children: [select(index)] });
const repeater: OrielNode = {
    type: "repeater",
    props: {
        name: "lines",
        addActionLabel: "Add item",
        reorderable: true,
        reorderableWithButtons: true,
        translations: { remove: "Remove :position", reorder: "Reorder :position", move_up: "Up :position", move_down: "Down :position", add_first: "None" },
    },
    children: [item("0"), item("1")],
    slots: { template: [item("*")] },
};

function table(label: string): Record<string, unknown> {
    const node = loadFixture<OrielNode>("nodes/select-modal-table-filled.json");
    const answer = structuredClone(node.slots!["select-action"]![0]!.slots!["modal-content"]![0]!) as { props: Record<string, unknown> };
    const columns = answer.props.columns as Array<Record<string, unknown>>;

    columns[0] = { ...columns[0]!, label, sortable: true };

    return { table: answer };
}

const modal = () => document.body.querySelector<HTMLElement>("[data-oriel-table-select-modal]");

beforeEach(() => {
    hoisted.sent.length = 0;
    hoisted.get.mockReset();
    hoisted.error.mockReset();
    document.body.innerHTML = "";
});

function mountRows() {
    const { context, values } = makeStubFormContext({ lines: [{ code: "a" }, { code: "b" }] });

    context.searchState = () => ({ _oriel_reactive: { state: { lines: values.lines } } });

    const wrapper = mount(OrielNodeRenderer, { props: { node: repeater }, ...withForm(context, { attachTo: document.body }) });
    const open = async (row: number): Promise<void> => {
        await wrapper.findAll("[data-oriel-table-select-trigger]")[row]!.trigger("click");
        await nextTick();
    };
    const close = async (): Promise<void> => {
        document.body.querySelector<HTMLElement>("[data-oriel-table-select-cancel]")!.click();
        await flushPromises();
    };

    return { wrapper, values, open, close };
}

async function answer(body: unknown, at = hoisted.sent.length - 1, status = 200): Promise<void> {
    hoisted.sent[at]!.answer(body, status);
    await flushPromises();
}

const sortByName = async (): Promise<void> => {
    document.body.querySelector<HTMLElement>('[data-slot="table-sort-column"]')!.click();
    await nextTick();
};

describeWithFixtures("a posted picker table", () => {
    it("posts its path and the form state on each opening, and draws the answer for that row", async () => {
        const { wrapper, open, close } = mountRows();

        expect(hoisted.sent).toEqual([]);

        await open(1);

        expect(hoisted.sent[0]).toMatchObject({
            method: "post",
            url: "/o/lines.%2A.project_id?action=plan",
            data: { path: "lines.1.project_id", table: true, _oriel_reactive: { state: { lines: [{ code: "a" }, { code: "b" }] } } },
        });
        expect(modal()!.querySelector("[data-oriel-table-select-loading]")).not.toBeNull();

        await answer(table("Row two"));

        expect(modal()!.textContent).toContain("Row two");
        expect(modal()!.querySelector("[data-oriel-table-select-loading]")).toBeNull();

        await close();
        await open(0);

        // Another row never shows the first row's table while its own is on the way.
        expect(hoisted.sent[1]!.data.path).toBe("lines.0.project_id");
        expect(modal()!.textContent).not.toContain("Row two");

        // Nor does reopening a row show the answer it had, which its state may no longer allow.
        await close();
        await open(1);

        expect(modal()!.textContent).not.toContain("Row two");
        expect(modal()!.querySelector("[data-oriel-table-select-loading]")).not.toBeNull();
        wrapper.unmount();
    });

    it("posts the table's parameters in the address, keeps them for that row and visits nothing", async () => {
        const { wrapper, open, close } = mountRows();

        await open(0);
        await answer(table("Name"));
        await sortByName();

        expect(decodeURIComponent(hoisted.sent[1]!.url)).toContain("project_id_table_select[sort]=name");
        expect(hoisted.sent[1]!.url).toContain("action=plan");
        expect(hoisted.get).not.toHaveBeenCalled();

        await answer(table("Name"));
        await close();
        await open(1);

        expect(decodeURIComponent(hoisted.sent[2]!.url)).not.toContain("[sort]");

        await answer(table("Name"));
        await close();
        await open(0);

        expect(decodeURIComponent(hoisted.sent[3]!.url)).toContain("project_id_table_select[sort]=name");
        wrapper.unmount();
    });

    it("ignores an answer a later request has overtaken", async () => {
        const { wrapper, open } = mountRows();

        await open(0);
        await answer(table("First"));
        await sortByName();
        await sortByName();
        await answer(table("Newest"), 2);
        await answer(table("Stale"), 1);

        expect(modal()!.textContent).toContain("Newest");
        expect(modal()!.textContent).not.toContain("Stale");
        wrapper.unmount();
    });

    it("says so when the request fails, and keeps the table it had", async () => {
        const { wrapper, open } = mountRows();

        await open(0);
        await answer(table("Kept"));
        await sortByName();
        await answer({ message: "expired" }, 1, 419);

        expect(hoisted.error).toHaveBeenCalledTimes(1);
        expect(modal()!.textContent).toContain("Kept");
        wrapper.unmount();
    });

    // The slide-over covers the list, so only the server or a script can move or drop a row under it.
    it("asks about the row where it is now, after a reorder under the open table", async () => {
        const { wrapper, open } = mountRows();

        await open(0);
        await answer(table("Name"));
        await wrapper.find("[data-oriel-repeater-move=down]").trigger("click");
        await nextTick();
        await sortByName();

        expect(hoisted.sent[1]!.data.path).toBe("lines.1.project_id");
        wrapper.unmount();
    });

    it("closes with its removed row, and the answer still on its way draws nothing", async () => {
        const { wrapper, open } = mountRows();

        await open(0);
        await wrapper.find('[aria-label="Remove 1"]').trigger("click");
        await flushPromises();
        await answer(table("Late"), 0);

        expect(document.querySelectorAll("[data-oriel-table-select-modal]")).toHaveLength(0);
        expect(hoisted.error).not.toHaveBeenCalled();
        wrapper.unmount();
    });

    it("asks about a row added in the browser before any round trip", async () => {
        const { wrapper, open } = mountRows();

        await wrapper.findAll("button").find((button) => button.text() === "Add item")!.trigger("click");
        await nextTick();
        await open(2);

        expect(hoisted.sent[0]!.data.path).toBe("lines.2.project_id");
        wrapper.unmount();
    });

    // A row added beside it redraws the list, which hands the field a new action node; the posted
    // table is no part of that node, so its parameters are not the node's to reset.
    it("keeps a row's parameters when the list redraws the field", async () => {
        const action = select("0").slots!["select-action"]![0]!;
        const wrapper = mount(OrielTableSelect, {
            attachTo: document.body,
            props: { action, values: [], labelFor: String, tablePost: "/o/x", tableBody: () => ({ path: "lines.0.project_id" }) },
        });
        const open = async (): Promise<void> => {
            await wrapper.find("[data-oriel-table-select-trigger]").trigger("click");
            await nextTick();
        };

        await open();
        await answer(table("Name"));
        await sortByName();
        await answer(table("Name"));
        document.body.querySelector<HTMLElement>("[data-oriel-table-select-cancel]")!.click();
        await wrapper.setProps({ action: { ...action } });
        await flushPromises();
        await open();

        expect(decodeURIComponent(hoisted.sent[2]!.url)).toContain("project_id_table_select[sort]=name");
        wrapper.unmount();
    });
});
