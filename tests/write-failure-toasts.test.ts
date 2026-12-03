import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, ref } from "vue";
import { toast } from "vue-sonner";
import OrielTableEditableCell from "@/components/table/OrielTableEditableCell.vue";
import { useOrielTableRowReorder } from "@/composables/orielTableRowReorder";
import { resetInlineBag } from "@/lib/inlineBag";
import { clearXsrfCookie, settle, stubXhr, type CapturedRequest } from "./xhr-stub";

// What the reader is told when a write that navigates nowhere fails, per kind, for the two
// sites that speak it with their own ladder: a cell edit and a record reorder. The table is the
// contract; the ladders themselves are an implementation detail.

const SERVER_TOAST = { oriel: { notifications: [{ id: "n1", title: "From the server", status: "danger" }] } };
const EXPIRED = "Your session has expired. Reload the page and try again.";
const THROTTLED = "Too many requests. Wait a moment and try again.";
const FORBIDDEN = "You are not allowed to make that change.";

type Answer = { status: number; body: unknown } | "offline";

interface Kind {
    name: string;
    answer: Answer;
    cell: (failed: string) => unknown[] | undefined;
    reorder: (failed: string) => unknown[] | undefined;
}

const speaks = (...args: unknown[]) => args;
const silent = undefined;

const KINDS: Kind[] = [
    { name: "validation", answer: { status: 422, body: { message: "Invalid.", errors: { value: ["Bad value."] } } }, cell: (f) => speaks(f, { description: "Bad value." }), reorder: (f) => speaks(f, { description: "Bad value." }) },
    { name: "expired", answer: { status: 419, body: {} }, cell: () => speaks(EXPIRED), reorder: () => speaks(EXPIRED) },
    { name: "expired with a server toast", answer: { status: 419, body: SERVER_TOAST }, cell: () => speaks(EXPIRED), reorder: () => speaks(EXPIRED) },
    { name: "throttled", answer: { status: 429, body: {} }, cell: () => speaks(THROTTLED), reorder: () => speaks(THROTTLED) },
    // The one place the two ladders disagree today (AR-5): the cell says the wait on top of the
    // server's toast, the reorder leaves it to the server's toast.
    { name: "throttled with a server toast", answer: { status: 429, body: SERVER_TOAST }, cell: () => speaks(THROTTLED), reorder: () => silent },
    { name: "forbidden", answer: { status: 403, body: {} }, cell: () => speaks(FORBIDDEN), reorder: () => speaks(FORBIDDEN) },
    { name: "forbidden with a server toast", answer: { status: 403, body: SERVER_TOAST }, cell: () => silent, reorder: () => silent },
    { name: "fatal", answer: { status: 500, body: { message: "SQLSTATE" } }, cell: (f) => speaks(f, { description: undefined }), reorder: (f) => speaks(f, { description: undefined }) },
    { name: "fatal with a server toast", answer: { status: 500, body: SERVER_TOAST }, cell: () => silent, reorder: () => silent },
    { name: "offline", answer: "offline", cell: (f) => speaks(f, { description: undefined }), reorder: (f) => speaks(f, { description: undefined }) },
];

let requests: CapturedRequest[];

beforeEach(() => {
    resetInlineBag();
    clearXsrfCookie();
    vi.restoreAllMocks();
    requests = stubXhr();
});

function answer(request: CapturedRequest, given: Answer): void {
    if (given === "offline") {
        request.fail();

        return;
    }

    request.respond(given.status, given.body);
}

describe("a failed cell edit", () => {
    it.each(KINDS)("$name", async ({ answer: given, cell }) => {
        const error = vi.spyOn(toast, "error").mockImplementation(() => "");
        const wrapper = mount(OrielTableEditableCell, {
            props: {
                column: { key: "field", label: "Field", type: "toggle", editable: { url: "/c" } },
                cell: { value: false },
                rowKey: "7",
                controlLabel: "Field for Apollo",
                savingLabel: "Saving",
                failedLabel: "Could not save Field",
                expiredLabel: EXPIRED,
                optionsLoadingLabel: "Loading",
                optionsEmptyLabel: "No options",
                optionsNoResultsLabel: "No results",
            },
        });

        await wrapper.get('[data-slot="table-edit-toggle"]').trigger("click");
        await settle();
        answer(requests[0]!, given);
        await vi.waitFor(() => expect(wrapper.get('[data-slot="table-edit-toggle"]').attributes("aria-checked")).toBe("false"));
        await settle();

        const expected = cell("Could not save Field");

        expect(error.mock.calls).toEqual(expected === undefined ? [] : [expected]);
    });
});

describe("a failed record reorder", () => {
    it.each(KINDS)("$name", async ({ answer: given, reorder }) => {
        const error = vi.spyOn(toast, "error").mockImplementation(() => "");
        const rows = ref([{ _key: "a" }, { _key: "b" }]);
        const table = useOrielTableRowReorder(
            { reorder: { url: "/rows/reorder", method: "post", active: true } },
            { displayRows: computed(() => rows.value), identityKey: computed(() => undefined), tr: (_key, fallback) => fallback, setReordering: () => {} },
            ref(null),
        );

        table.recordReorder.step("a", 1);
        await settle();
        answer(requests[0]!, given);
        await vi.waitFor(() => expect(table.recordReorder.pending.value).toBe(false));
        await settle();

        const expected = reorder("Could not save the new order.");

        expect(error.mock.calls).toEqual(expected === undefined ? [] : [expected]);
    });
});
