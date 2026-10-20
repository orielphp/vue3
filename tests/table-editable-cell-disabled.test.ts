import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OrielTableEditableCell from "@/components/table/OrielTableEditableCell.vue";
import { resetInlineBag } from "@/lib/inlineBag";
import { clearXsrfCookie, settle, stubXhr, type CapturedRequest } from "./xhr-stub";

// A per-row disabled(): the server puts `disabled: true` on the locked row's cell, not the column.

function mountCell(cell: unknown) {
    return mount(OrielTableEditableCell, {
        props: {
            column: { key: "done", label: "Done", type: "toggle", editable: { url: "/tasks/cell" } },
            cell,
            rowKey: "7",
            controlLabel: "Done for Apollo",
            savingLabel: "Saving",
            failedLabel: "Could not save Done",
            expiredLabel: "Your session has expired. Reload the page and try again.",
            optionsLoadingLabel: "Loading…",
            optionsEmptyLabel: "No options",
            optionsNoResultsLabel: "No results found",
        },
    });
}

let requests: CapturedRequest[];

beforeEach(() => {
    resetInlineBag();
    clearXsrfCookie();
    vi.restoreAllMocks();
    requests = stubXhr();
});

describe("a per-row disabled cell", () => {
    it("renders the locked row's control inert and never dispatches", async () => {
        const control = mountCell({ value: false, disabled: true }).get('[data-slot="table-edit-toggle"]');

        expect(control.attributes("disabled")).toBeDefined();
        await control.trigger("click");
        await settle();

        expect(requests).toHaveLength(0);
    });

    it("keeps an unlocked row's cell live", async () => {
        const control = mountCell({ value: false }).get('[data-slot="table-edit-toggle"]');

        expect(control.attributes("disabled")).toBeUndefined();
        await control.trigger("click");
        await settle();

        expect(requests).toHaveLength(1);
    });
});
