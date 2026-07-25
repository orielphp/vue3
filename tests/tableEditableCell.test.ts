import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OrielTableEditableCell from "@/components/table/OrielTableEditableCell.vue";
import { resetInlineBag } from "@/lib/inlineBag";

// ADR-0033 C1/C2: the three editable presentations, their commit semantics, and
// the tolerance fallback for a type the renderer does not know.

function jsonResponse(status: number, body: unknown): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: () => Promise.resolve(body),
    } as unknown as Response;
}

function mountCell(column: Record<string, unknown>, cell: unknown) {
    return mount(OrielTableEditableCell, {
        props: {
            column: { key: "field", label: "Field", ...column },
            cell,
            rowKey: "7",
            controlLabel: "Field for Apollo",
            savingLabel: "Saving",
            failedLabel: "Could not save Field",
        },
    });
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
    resetInlineBag();
    vi.restoreAllMocks();
    fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { cell: { value: true } }));
    vi.stubGlobal("fetch", fetchMock);
});

function lastBody(): Record<string, unknown> {
    return JSON.parse(fetchMock.mock.calls.at(-1)![1].body);
}

describe("toggle cell", () => {
    it("commits the ADR-0033 D2 payload the moment it flips", async () => {
        const wrapper = mountCell(
            { type: "toggle", editable: { url: "/tasks/cell" } },
            { value: false },
        );

        await wrapper.get('[data-slot="table-edit-toggle"]').trigger("click");

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(lastBody()).toEqual({ key: "7", column: "field", value: true });
    });

    it("carries the composed accessible name", () => {
        const wrapper = mountCell({ type: "toggle", editable: { url: "/c" } }, { value: false });

        expect(wrapper.get('[data-slot="table-edit-toggle"]').attributes("aria-label")).toBe("Field for Apollo");
    });

    it("renders inert with no endpoint, and never dispatches", async () => {
        const wrapper = mountCell({ type: "toggle" }, { value: true });
        const control = wrapper.get('[data-slot="table-edit-toggle"]');

        expect(control.attributes("disabled")).toBeDefined();
        await control.trigger("click");

        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe("select cell", () => {
    const OPTIONS = [
        { value: "todo", label: "To do" },
        { value: "doing", label: "Doing" },
    ];

    it("shows the selected option's label, not its raw value", () => {
        const wrapper = mountCell(
            { type: "select", editable: { url: "/c" }, options: OPTIONS },
            { value: "doing" },
        );

        expect(wrapper.get('[data-slot="table-edit-select"]').text()).toContain("Doing");
    });

    it("names the trigger with the composed label", () => {
        const wrapper = mountCell(
            { type: "select", editable: { url: "/c" }, options: OPTIONS },
            { value: "todo" },
        );

        expect(wrapper.get('[data-slot="table-edit-select"]').attributes("aria-label")).toBe("Field for Apollo");
    });
});

describe("text input cell", () => {
    it("commits on blur, once, with the typed value", async () => {
        const wrapper = mountCell(
            { type: "text-input", editable: { url: "/tasks/cell" } },
            { value: "old" },
        );
        const input = wrapper.get('[data-slot="table-edit-input"]');

        await input.setValue("new");
        await input.trigger("blur");

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(lastBody().value).toBe("new");
    });

    it("commits on Enter", async () => {
        const wrapper = mountCell({ type: "text-input", editable: { url: "/c" } }, { value: "old" });
        const input = wrapper.get('[data-slot="table-edit-input"]');

        await input.setValue("new");
        await input.trigger("keydown", { key: "Enter" });

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(lastBody().value).toBe("new");
    });

    it("does not commit per keystroke, matching v5's x-model.lazy", async () => {
        const wrapper = mountCell({ type: "text-input", editable: { url: "/c" } }, { value: "" });
        const input = wrapper.get('[data-slot="table-edit-input"]');

        await input.setValue("a");
        await input.setValue("ab");
        await input.setValue("abc");

        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("reverts an uncommitted edit on Escape and dispatches nothing", async () => {
        const wrapper = mountCell({ type: "text-input", editable: { url: "/c" } }, { value: "old" });
        const input = wrapper.get('[data-slot="table-edit-input"]');

        await input.setValue("half-typed");
        await input.trigger("keydown", { key: "Escape" });

        expect(fetchMock).not.toHaveBeenCalled();
        expect((input.element as HTMLInputElement).value).toBe("old");
    });

    it("does not re-commit on the blur that follows an Enter commit", async () => {
        const wrapper = mountCell({ type: "text-input", editable: { url: "/c" } }, { value: "old" });
        const input = wrapper.get('[data-slot="table-edit-input"]');

        await input.setValue("new");
        await input.trigger("keydown", { key: "Enter" });
        await input.trigger("blur");

        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("carries its bounded input type", () => {
        const wrapper = mountCell(
            { type: "text-input", editable: { url: "/c" }, inputType: "number" },
            { value: 3 },
        );

        expect(wrapper.get('[data-slot="table-edit-input"]').attributes("type")).toBe("number");
    });
});

describe("tolerance", () => {
    it("falls back to read-only text and warns once for an unknown editable type", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

        const wrapper = mountCell({ type: "colour-picker", editable: { url: "/c" } }, { value: "red" });

        expect(wrapper.find('[data-slot="table-edit-input"]').exists()).toBe(false);
        expect(wrapper.text()).toBe("red");
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('Unknown editable column type "colour-picker"'));
    });
});
