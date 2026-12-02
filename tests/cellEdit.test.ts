import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";
import { postCellEdit, resolveCellEditUrl } from "@/lib/cellEdit";
import { inlineNotifications, resetInlineBag } from "@/lib/inlineBag";
import { useCellEdit } from "@/composables/orielCellEdit";
import { clearXsrfCookie, seedXsrfCookie, settle, stubXhr } from "./xhr-stub";

// The non-navigating edit dispatch, its optimistic rollback, and the sequence guard that makes
// optimism safe. XMLHttpRequest is stubbed rather than Inertia's client, so the real XhrHttpClient
// runs and the CSRF header checked is the one Inertia puts on the wire. Neither Pest layer can see
// a missing token, since CSRF is skipped in the testing environment.

beforeEach(() => {
    resetInlineBag();
    clearXsrfCookie();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe("resolveCellEditUrl", () => {
    it("substitutes {key} and leaves a placeholder-free endpoint alone", () => {
        expect(resolveCellEditUrl("/tasks/{key}/cell", "7")).toBe("/tasks/7/cell");
        expect(resolveCellEditUrl("/tasks/cell", "7")).toBe("/tasks/cell");
    });

    it("encodes a key that would otherwise break the path", () => {
        expect(resolveCellEditUrl("/tasks/{key}/cell", "a/b")).toBe("/tasks/a%2Fb/cell");
    });
});

describe("postCellEdit", () => {
    async function dispatch(
        url = "/tasks/cell",
        method = "post",
        payload = { key: "1", column: "done", value: true as unknown },
    ) {
        const captured = stubXhr();
        const pending = postCellEdit(url, method, payload);

        await settle();

        return { request: captured[0]!, captured, pending };
    }

    it("posts the ADR-0033 D2 payload as JSON", async () => {
        const { request, pending } = await dispatch();

        expect(request.url).toBe("/tasks/cell");
        expect(request.method).toBe("POST");
        expect(JSON.parse(String(request.body))).toEqual({ key: "1", column: "done", value: true });
        expect(request.headers.Accept).toBe("application/json");

        request.respond(200, { cell: { value: true } });
        await expect(pending).resolves.toMatchObject({ ok: true });
    });

    it("sends the XSRF cookie back as the X-XSRF-TOKEN header, URL-decoded", async () => {
        // Laravel writes the encrypted token into the cookie URL-encoded and reads the header back
        // through the encrypter; a still-encoded header fails to decrypt, which is a 419.
        seedXsrfCookie("eyJpdiI6ImFiYyJ9==");

        const { request, pending } = await dispatch();

        expect(request.headers["X-XSRF-TOKEN"]).toBe("eyJpdiI6ImFiYyJ9==");
        expect(request.headers["X-Requested-With"]).toBe("XMLHttpRequest");

        request.respond(200, {});
        await pending;
    });

    it("sends no token header when the host set no cookie", async () => {
        const { request, pending } = await dispatch();

        expect(request.headers["X-XSRF-TOKEN"]).toBeUndefined();

        request.respond(200, {});
        await pending;
    });

    it("honours a non-default method", async () => {
        const { request, pending } = await dispatch("/tasks/cell", "patch", { key: "1", column: "n", value: "x" });

        expect(request.method).toBe("PATCH");

        request.respond(200, {});
        await pending;
    });

    it("reads the column's message out of a 422 error bag", async () => {
        const { request, pending } = await dispatch("/c", "post", { key: "1", column: "estimate", value: 200 });

        request.respond(422, { message: "fallback", errors: { estimate: ["Too big."] } });

        const response = await pending;

        expect(response.ok).toBe(false);
        expect(response.error).toBe("Too big.");
    });

    it("resolves rather than throwing when the network dies", async () => {
        const { request, pending } = await dispatch("/c", "post", { key: "1", column: "n", value: 1 });

        request.fail();

        const response = await pending;

        expect(response).toMatchObject({ ok: false, expired: false, throttled: false, forbidden: false });
    });

    it("sends a get or delete endpoint as a post, since core allows only post, put and patch", async () => {
        const get = await dispatch("/c", "get");
        get.request.respond(200, {});
        await get.pending;

        const del = await dispatch("/c", "DELETE");

        expect(get.request.method).toBe("POST");
        expect(del.request.method).toBe("POST");

        del.request.respond(200, {});
        await del.pending;
    });
});

describe("useCellEdit", () => {
    function setup(serverValue: unknown = false) {
        const source = ref(serverValue);
        const onFailure = vi.fn();
        const cell = useCellEdit<unknown>({
            endpoint: () => ({ url: "/tasks/cell" }),
            rowKey: "1",
            column: "done",
            serverValue: () => source.value,
            onFailure,
        });

        return { cell, source, onFailure };
    }

    it("shows the new value immediately and clears pending when it settles", async () => {
        const captured = stubXhr();

        const { cell } = setup(false);
        cell.commit(true);

        // Optimistic: the cell reads true before the server has answered.
        expect(cell.value.value).toBe(true);
        expect(cell.pending.value).toBe(true);

        await settle();
        captured[0]!.respond(200, { cell: { value: true } });

        await vi.waitFor(() => expect(cell.pending.value).toBe(false));
        expect(cell.value.value).toBe(true);
    });

    it("rolls back to the pre-commit value and reports the failure", async () => {
        const captured = stubXhr();

        const { cell, onFailure } = setup(false);
        cell.commit(true);
        expect(cell.value.value).toBe(true);

        await settle();
        captured[0]!.respond(422, { errors: { done: ["Nope."] } });

        await vi.waitFor(() => expect(cell.pending.value).toBe(false));

        expect(cell.value.value).toBe(false);
        expect(onFailure).toHaveBeenCalledWith({ message: "Nope.", spokenByServer: false, expired: false, throttled: false, forbidden: false });
    });

    it("reports a 419 as expired, and still rolls the cell back", async () => {
        const captured = stubXhr();

        const { cell, onFailure } = setup(false);
        cell.commit(true);

        await settle();
        captured[0]!.respond(419, { message: "CSRF token mismatch." });

        await vi.waitFor(() => expect(cell.pending.value).toBe(false));

        // Rollback holds on the expiry path too: the value never reached the server, so the cell
        // must not keep showing it.
        expect(cell.value.value).toBe(false);
        expect(onFailure).toHaveBeenCalledWith(
            expect.objectContaining({ expired: true, spokenByServer: false }),
        );
    });

    it("reports a 403 as forbidden, with the toast core sent, and rolls the cell back", async () => {
        const captured = stubXhr();

        const { cell, onFailure } = setup(false);
        cell.commit(true);

        await settle();
        captured[0]!.respond(403, {
            message: "No.",
            oriel: { notifications: [{ id: "n1", title: "Not saved", body: "No.", status: "danger" }] },
        });

        await vi.waitFor(() => expect(cell.pending.value).toBe(false));

        expect(cell.value.value).toBe(false);
        expect(inlineNotifications().value[0]!.title).toBe("Not saved");
        expect(onFailure).toHaveBeenCalledWith({ message: undefined, spokenByServer: true, expired: false, throttled: false, forbidden: true });
    });

    it("reports a bare Laravel 403 as forbidden, with nothing spoken by the server", async () => {
        const captured = stubXhr();

        const { cell, onFailure } = setup(false);
        cell.commit(true);

        await settle();
        captured[0]!.respond(403, { message: "This action is unauthorized." });

        await vi.waitFor(() => expect(cell.pending.value).toBe(false));

        expect(onFailure).toHaveBeenCalledWith(expect.objectContaining({ forbidden: true, spokenByServer: false }));
    });

    it("never hands a 500's message to the caller, which is the exception text under APP_DEBUG", async () => {
        const captured = stubXhr();

        const { cell, onFailure } = setup(false);
        cell.commit(true);

        await settle();
        captured[0]!.respond(500, { message: "SQLSTATE[23000]: Integrity constraint violation" });

        await vi.waitFor(() => expect(cell.pending.value).toBe(false));

        expect(cell.value.value).toBe(false);
        expect(onFailure).toHaveBeenCalledWith({ message: undefined, spokenByServer: false, expired: false, throttled: false, forbidden: false });
    });

    it("rolls back to the value the first edit settled on when the second is refused (R4-06)", async () => {
        const captured = stubXhr();

        const { cell } = setup("a");
        cell.commit("b");
        cell.commit("c");

        await settle();

        captured[0]!.respond(200, { cell: { value: "b" } });
        await vi.waitFor(() => expect(cell.value.value).toBe("b"));

        captured[1]!.respond(422, { errors: { done: ["No."] } });
        await vi.waitFor(() => expect(cell.pending.value).toBe(false));

        // The record holds b. Rolling back to the pre-commit a would show a value that is not stored.
        expect(cell.value.value).toBe("b");
    });

    it("lets an accepted first edit land after the second was refused, so the cell shows what is stored (R4-06)", async () => {
        const captured = stubXhr();

        const { cell } = setup("a");
        cell.commit("b");
        cell.commit("c");

        await settle();

        captured[1]!.respond(422, { errors: { done: ["No."] } });
        await vi.waitFor(() => expect(cell.value.value).toBe("a"));

        captured[0]!.respond(200, { cell: { value: "b" } });
        await vi.waitFor(() => expect(cell.pending.value).toBe(false));

        expect(cell.value.value).toBe("b");
    });

    it("takes the server's re-serialized cell over the optimistic value", async () => {
        // This is what keeps a server-computed decoration honest: the client
        // cannot derive a badge colour from a closure that lives on the server.
        const captured = stubXhr();

        const { cell } = setup("todo");
        cell.commit("done");

        await settle();
        captured[0]!.respond(200, { cell: { value: "DONE" } });

        await vi.waitFor(() => expect(cell.pending.value).toBe(false));

        expect(cell.value.value).toBe("DONE");
    });

    it("settles on the latest edit when two responses arrive out of order", async () => {
        const captured = stubXhr();

        const { cell } = setup("a");
        cell.commit("b");
        cell.commit("c");

        await settle();

        // The SECOND request answers first, then the stale first one lands.
        captured[1]!.respond(200, { cell: { value: "c" } });
        await vi.waitFor(() => expect(cell.value.value).toBe("c"));

        captured[0]!.respond(200, { cell: { value: "b" } });
        await vi.waitFor(() => expect(cell.pending.value).toBe(false));

        // Without the sequence guard the stale "b" would win here.
        expect(cell.value.value).toBe("c");
    });

    it("does not roll back a superseded edit when the stale response failed", async () => {
        const captured = stubXhr();

        const { cell } = setup("a");
        cell.commit("b");
        cell.commit("c");

        await settle();

        captured[1]!.respond(200, { cell: { value: "c" } });
        await vi.waitFor(() => expect(cell.value.value).toBe("c"));

        captured[0]!.respond(422, { errors: { done: ["stale"] } });
        await vi.waitFor(() => expect(cell.pending.value).toBe(false));

        expect(cell.value.value).toBe("c");
    });

    it("pushes an inline notification bag into the shared store", async () => {
        const captured = stubXhr();

        const { cell, onFailure } = setup(false);
        cell.commit(true);

        await settle();
        captured[0]!.respond(422, {
            errors: { done: ["Nope."] },
            oriel: { notifications: [{ id: "n1", title: "Could not save", status: "danger" }] },
        });

        await vi.waitFor(() => expect(cell.pending.value).toBe(false));

        expect(inlineNotifications().value).toHaveLength(1);
        expect(inlineNotifications().value[0]!.title).toBe("Could not save");
        // The server spoke, so the cell must not raise a second, duplicate toast.
        expect(onFailure).toHaveBeenCalledWith({ message: "Nope.", spokenByServer: true, expired: false, throttled: false, forbidden: false });
    });

    it("never dispatches when the column is disabled", async () => {
        const captured = stubXhr();

        const cell = useCellEdit<unknown>({
            endpoint: () => ({ url: "/tasks/cell", disabled: true }),
            rowKey: "1",
            column: "done",
            serverValue: () => false,
        });

        cell.commit(true);
        await settle();

        expect(captured).toHaveLength(0);
        expect(cell.value.value).toBe(false);
    });

    it("re-seeds from a re-serialized envelope, but not mid-flight", async () => {
        const captured = stubXhr();

        const { cell, source } = setup("a");

        // A navigation while idle re-seeds the cell.
        source.value = "b";
        await nextTick();
        expect(cell.value.value).toBe("b");

        // A partial reload landing mid-edit must not yank the cell out from
        // under the request the reader is waiting on.
        cell.commit("c");
        source.value = "d";
        await nextTick();
        expect(cell.value.value).toBe("c");

        await settle();
        captured[0]!.respond(200, { cell: { value: "c" } });

        await vi.waitFor(() => expect(cell.pending.value).toBe(false));
    });

    it("restores the settled value on revert", () => {
        stubXhr();

        const { cell } = setup("original");
        cell.value.value = "half-typed";

        cell.revert();

        expect(cell.value.value).toBe("original");
    });
});
