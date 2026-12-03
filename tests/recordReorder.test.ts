import { beforeEach, describe, expect, it, vi } from "vitest";
import { computed, ref } from "vue";
import { toast } from "vue-sonner";
import { useOrielTableRowReorder } from "@/composables/orielTableRowReorder";
import { postRecordReorder } from "@/lib/recordReorder";
import { resetInlineBag } from "@/lib/inlineBag";
import { useRecordReorder } from "@/composables/orielRecordReorder";
import { clearXsrfCookie, settle, stubXhr } from "./xhr-stub";

// The reorder claim and the three input paths that produce one. XMLHttpRequest is stubbed rather
// than Inertia's client, so the real XhrHttpClient runs and the CSRF header asserted is the one on
// the wire; neither Pest layer can see a CSRF failure, since both sit inside Laravel's testing
// exemption.

beforeEach(() => {
    resetInlineBag();
    clearXsrfCookie();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe("postRecordReorder", () => {
    async function dispatch(url = "/rows/reorder", method = "post", payload = { keys: ["2", "1"] }) {
        const captured = stubXhr();
        const pending = postRecordReorder(url, method, payload);

        await settle();

        return { request: captured[0]!, pending };
    }

    it("posts the full ordered key list, which IS the feature", async () => {
        const { request, pending } = await dispatch();

        expect(request.url).toBe("/rows/reorder");
        expect(request.method).toBe("POST");
        // The whole claim, in order. Not a moved key and a position: a stateless
        // server has nothing to reconstruct the order that gave a position its
        // meaning.
        expect(JSON.parse(String(request.body))).toEqual({ keys: ["2", "1"] });
        expect(request.headers.Accept).toBe("application/json");

        request.respond(200, {});
        await expect(pending).resolves.toMatchObject({ ok: true });
    });

    it("keeps the caller's query string, which is what scopes the claim server side", async () => {
        // Table::validateReorder() resolves the filtered set out of exactly these
        // parameters. Strip them and every filtered reorder becomes an
        // out-of-scope refusal.
        const { request, pending } = await dispatch("/rows/reorder?tasks%5Bfilter%5D%5Bdone%5D=1");

        expect(request.url).toBe("/rows/reorder?tasks%5Bfilter%5D%5Bdone%5D=1");

        request.respond(200, {});
        await pending;
    });

    it("honours a non-default method", async () => {
        const { request, pending } = await dispatch("/rows/reorder", "patch");

        expect(request.method).toBe("PATCH");

        request.respond(200, {});
        await pending;
    });

    it("reads the boundary's message out of a 422 bag", async () => {
        const { request, pending } = await dispatch();

        request.respond(422, {
            message: "fallback",
            errors: { keys: ["That new order names a row this table does not currently show."] },
        });

        const response = await pending;

        expect(response.ok).toBe(false);
        expect(response.error).toBe("That new order names a row this table does not currently show.");
    });
});

describe("useRecordReorder", () => {
    function harness(keys = ["a", "b", "c"], active = true) {
        const serverKeys = ref(keys);
        const onFailure = vi.fn();

        const reorder = useRecordReorder({
            onFailure,
            endpoint: () => ({ url: "/rows/reorder", method: "post", active }),
            serverKeys: () => serverKeys.value,
            labelFor: (key) => key.toUpperCase(),
            tr: (_key, fallback) => fallback,
        });

        return { reorder, serverKeys, onFailure };
    }

    it("does nothing at all while the mode is off", () => {
        const captured = stubXhr();
        const { reorder } = harness(["a", "b", "c"], false);

        reorder.step("a", 1);

        expect(reorder.order.value).toEqual(["a", "b", "c"]);
        expect(captured).toHaveLength(0);
    });

    // The three input paths, each asserted on the request it makes rather than the DOM: the server
    // produces the same rows either way, so a DOM assertion would pass on a feature that never
    // posts.

    it("carries the page's query string, which scopes the claim to the reader's tab and filters", async () => {
        window.history.replaceState(null, "", "/rows?tab=cancelled&filter%5Bdone%5D=1");
        const captured = stubXhr();
        const { reorder } = harness();

        reorder.step("a", 1);
        await settle();

        window.history.replaceState(null, "", "/");
        expect(captured[0]!.url).toBe("/rows/reorder?tab=cancelled&filter%5Bdone%5D=1");
    });

    it("commits the whole new order when a BUTTON moves a row down", async () => {
        const captured = stubXhr();
        const { reorder } = harness();

        reorder.step("a", 1);
        await settle();

        expect(reorder.order.value).toEqual(["b", "a", "c"]);
        expect(JSON.parse(String(captured[0]!.body))).toEqual({ keys: ["b", "a", "c"] });
    });

    it("commits once on DROP, not once per arrow press, on the keyboard path", async () => {
        const captured = stubXhr();
        const { reorder } = harness();

        reorder.onReorderKeydown(new KeyboardEvent("keydown", { key: " " }), "a");
        expect(reorder.grabbedKey.value).toBe("a");
        expect(reorder.announcement.value).toContain("Grabbed A");

        reorder.onReorderKeydown(new KeyboardEvent("keydown", { key: "ArrowDown" }), "a");
        reorder.onReorderKeydown(new KeyboardEvent("keydown", { key: "ArrowDown" }), "a");
        await settle();

        // Two moves, no request yet: the row is still being positioned.
        expect(reorder.order.value).toEqual(["b", "c", "a"]);
        expect(captured).toHaveLength(0);

        reorder.onReorderKeydown(new KeyboardEvent("keydown", { key: " " }), "a");
        await settle();

        expect(reorder.grabbedKey.value).toBeNull();
        expect(captured).toHaveLength(1);
        expect(JSON.parse(String(captured[0]!.body))).toEqual({ keys: ["b", "c", "a"] });
    });

    it("commits the sequence the POINTER drag read out of the DOM", async () => {
        const captured = stubXhr();
        const { reorder } = harness();

        reorder.applyOrder(["c", "a", "b"]);
        await settle();

        expect(JSON.parse(String(captured[0]!.body))).toEqual({ keys: ["c", "a", "b"] });
    });

    it("uses the up and down axis, where the ADR-0025 column reorder uses left and right", () => {
        stubXhr();
        const { reorder } = harness();

        reorder.onReorderKeydown(new KeyboardEvent("keydown", { key: " " }), "b");
        reorder.onReorderKeydown(new KeyboardEvent("keydown", { key: "ArrowLeft" }), "b");

        // A left arrow means nothing to a row, so nothing moved.
        expect(reorder.order.value).toEqual(["a", "b", "c"]);

        reorder.onReorderKeydown(new KeyboardEvent("keydown", { key: "ArrowUp" }), "b");
        expect(reorder.order.value).toEqual(["b", "a", "c"]);
    });

    it("restores the order the grab started from when Escape cancels, and posts nothing", async () => {
        const captured = stubXhr();
        const { reorder } = harness();

        reorder.onReorderKeydown(new KeyboardEvent("keydown", { key: "Enter" }), "a");
        reorder.onReorderKeydown(new KeyboardEvent("keydown", { key: "ArrowDown" }), "a");
        expect(reorder.order.value).toEqual(["b", "a", "c"]);

        reorder.onReorderKeydown(new KeyboardEvent("keydown", { key: "Escape" }), "a");
        await settle();

        expect(reorder.order.value).toEqual(["a", "b", "c"]);
        expect(reorder.grabbedKey.value).toBeNull();
        expect(reorder.announcement.value).toContain("cancelled");
        expect(captured).toHaveLength(0);
    });

    it("posts nothing for a lift that put the row back where it started", async () => {
        const captured = stubXhr();
        const { reorder } = harness();

        reorder.onReorderKeydown(new KeyboardEvent("keydown", { key: " " }), "b");
        reorder.onReorderKeydown(new KeyboardEvent("keydown", { key: "ArrowUp" }), "b");
        reorder.onReorderKeydown(new KeyboardEvent("keydown", { key: "ArrowDown" }), "b");
        reorder.onReorderKeydown(new KeyboardEvent("keydown", { key: " " }), "b");
        await settle();

        expect(reorder.order.value).toEqual(["a", "b", "c"]);
        expect(captured).toHaveLength(0);
    });

    it("announces the new row position, one-based, out of the total", () => {
        stubXhr();
        const { reorder } = harness();

        reorder.step("a", 1);

        expect(reorder.announcement.value).toBe("Moved A to row 2 of 3.");
        expect(reorder.positionOf("a")).toBe(2);
    });

    it("refuses to move past either end", async () => {
        const captured = stubXhr();
        const { reorder } = harness();

        reorder.step("a", -1);
        reorder.step("c", 1);
        await settle();

        expect(reorder.order.value).toEqual(["a", "b", "c"]);
        expect(captured).toHaveLength(0);
    });

    it("ignores a drag result that is not a permutation of the rows on screen", async () => {
        const captured = stubXhr();
        const { reorder } = harness();

        reorder.applyOrder(["a", "b"]);
        reorder.applyOrder(["a", "b", "z"]);
        await settle();

        expect(reorder.order.value).toEqual(["a", "b", "c"]);
        expect(captured).toHaveLength(0);
    });

    it("rolls the order back to what the server last served when a claim is refused", async () => {
        const captured = stubXhr();
        const { reorder } = harness();

        reorder.step("a", 1);
        await settle();
        expect(reorder.order.value).toEqual(["b", "a", "c"]);

        captured[0]!.respond(422, { errors: { keys: ["Nope."] } });
        // waitFor rather than settle: a response travels further through the client's promise
        // chain than a send does.
        await vi.waitFor(() => expect(reorder.pending.value).toBe(false));

        expect(reorder.order.value).toEqual(["a", "b", "c"]);
    });

    it("rolls back to the order the first move settled on when the second is refused (R4-06)", async () => {
        const captured = stubXhr();
        const { reorder } = harness();

        reorder.step("a", 1);
        await settle();
        reorder.step("c", -1);
        await settle();

        captured[0]!.respond(200, {});
        await vi.waitFor(() => expect(reorder.pending.value).toBe(true));
        captured[1]!.respond(422, { errors: { keys: ["No."] } });
        await vi.waitFor(() => expect(reorder.pending.value).toBe(false));

        // The server holds the first move, so that is the order the rows go back to.
        expect(reorder.order.value).toEqual(["b", "a", "c"]);
    });

    it("lets an accepted first move land after the second was refused (R4-06)", async () => {
        const captured = stubXhr();
        const { reorder } = harness();

        reorder.step("a", 1);
        await settle();
        reorder.step("c", -1);
        await settle();

        captured[1]!.respond(422, { errors: { keys: ["No."] } });
        await vi.waitFor(() => expect(reorder.order.value).toEqual(["a", "b", "c"]));
        captured[0]!.respond(200, {});
        await vi.waitFor(() => expect(reorder.pending.value).toBe(false));

        expect(reorder.order.value).toEqual(["b", "a", "c"]);
    });

    it("reports a 403 as forbidden and a 500 without its message", async () => {
        const captured = stubXhr();
        const { reorder, onFailure } = harness();

        reorder.step("a", 1);
        await settle();
        captured[0]!.respond(403, { message: "No.", oriel: { notifications: [{ id: "n", title: "Not saved", status: "danger" }] } });
        await vi.waitFor(() => expect(reorder.pending.value).toBe(false));

        expect(onFailure).toHaveBeenLastCalledWith({ message: undefined, spokenByServer: true, expired: false, throttled: false, forbidden: true });

        reorder.step("a", 1);
        await settle();
        captured[1]!.respond(500, { message: "SQLSTATE[HY000]: General error" });
        await vi.waitFor(() => expect(reorder.pending.value).toBe(false));

        expect(onFailure).toHaveBeenLastCalledWith({ message: undefined, spokenByServer: false, expired: false, throttled: false, forbidden: false });
    });

    it("settles on the second of two fast moves, never on whichever response lands last", async () => {
        const captured = stubXhr();
        const { reorder } = harness();

        reorder.step("a", 1);
        await settle();
        reorder.step("c", -1);
        await settle();

        expect(captured).toHaveLength(2);

        // The SECOND response lands first, then the stale first one.
        captured[1]!.respond(200, {});
        await vi.waitFor(() => expect(reorder.pending.value).toBe(true));
        captured[0]!.respond(422, { errors: { keys: ["Stale."] } });
        await vi.waitFor(() => expect(reorder.pending.value).toBe(false));

        // The stale refusal did not roll anything back.
        expect(reorder.order.value).toEqual(["b", "c", "a"]);
    });

    it("re-seeds from a new server order, but not while a claim is in flight", async () => {
        const captured = stubXhr();
        const { reorder, serverKeys } = harness();

        reorder.step("a", 1);
        await settle();

        // A partial reload landing mid-flight must not yank the rows out from
        // under the move the reader is waiting on.
        serverKeys.value = ["c", "b", "a"];
        await settle();
        expect(reorder.order.value).toEqual(["b", "a", "c"]);

        captured[0]!.respond(200, {});
        await vi.waitFor(() => expect(reorder.pending.value).toBe(false));

        serverKeys.value = ["c", "a", "b"];
        await settle();
        expect(reorder.order.value).toEqual(["c", "a", "b"]);
    });
});

describe("the table's failure toast", () => {
    // Which message the table chooses for a refused claim, as the cell chooses for an edit.
    async function refuse(status: number, body: unknown): Promise<ReturnType<typeof vi.spyOn>> {
        const error = vi.spyOn(toast, "error").mockImplementation(() => "");
        const captured = stubXhr();
        const rows = ref([{ _key: "a" }, { _key: "b" }]);
        const table = useOrielTableRowReorder(
            { reorder: { url: "/rows/reorder", method: "post", active: true } },
            {
                displayRows: computed(() => rows.value),
                identityKey: computed(() => undefined),
                tr: (_key, fallback) => fallback,
                setReordering: () => {},
            },
            ref(null),
        );

        table.recordReorder.step("a", 1);
        await settle();
        captured[0]!.respond(status, body);
        await vi.waitFor(() => expect(table.recordReorder.pending.value).toBe(false));

        return error;
    }

    it("says why on a bare 403", async () => {
        expect(await refuse(403, { message: "This action is unauthorized." })).toHaveBeenCalledWith("You are not allowed to make that change.");
    });

    it("tells the reader to wait on a 429", async () => {
        expect(await refuse(429, {})).toHaveBeenCalledWith("Too many requests. Wait a moment and try again.");
    });

    it("leaves a refusal that carried its own toast to that toast", async () => {
        const error = await refuse(403, { oriel: { notifications: [{ id: "n", title: "Not saved", status: "danger" }] } });

        expect(error).not.toHaveBeenCalled();
    });

    it("never puts a 500's message in the toast", async () => {
        expect(await refuse(500, { message: "SQLSTATE[HY000]" })).toHaveBeenCalledWith("Could not save the new order.", { description: undefined });
    });

    // A policy's own 404 or 409 is the failure toast, never silence and never "not allowed" (D18).
    it.each([404, 409])("says the generic failure on a bare %i, never that it is not allowed", async (status) => {
        const error = await refuse(status, { message: "Gone." });

        expect(error).toHaveBeenCalledTimes(1);
        expect(error).toHaveBeenCalledWith("Could not save the new order.", { description: undefined });
    });

    it.each([404, 409])("leaves a %i that carried its own toast to that toast", async (status) => {
        const error = await refuse(status, { oriel: { notifications: [{ id: "n", title: "Not saved", status: "danger" }] } });

        expect(error).not.toHaveBeenCalled();
    });
});
