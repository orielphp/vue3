import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";
import { postCellEdit, resolveCellEditUrl } from "@/lib/cellEdit";
import { inlineNotifications, resetInlineBag } from "@/lib/inlineBag";
import { useCellEdit } from "@/composables/orielCellEdit";
import { clearXsrfCookie, seedXsrfCookie, settle, stubXhr } from "./xhr-stub";

// ADR-0033 D1/D3/D4/D5: the non-navigating edit dispatch, its optimistic
// rollback, and the sequence guard that makes optimism safe.
//
// These tests stub XMLHttpRequest rather than Inertia's client, so the REAL
// XhrHttpClient runs: the CSRF header these assertions check is the one
// Inertia puts on the wire, not one this suite invented. That is the whole
// point of the 2026-07-25 amendment — the bespoke fetch it replaced sent no
// token at all, and no test could see it because both Pest layers run in the
// testing environment, where Laravel's CSRF middleware short-circuits.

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
    /** Fires an edit and hands back the captured request, unanswered. */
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
        // Laravel writes the encrypted token into the cookie URL-encoded, and
        // reads the header back through the encrypter. A header carrying the
        // still-encoded value fails to decrypt, which is a 419 — verified
        // against the live app, not assumed.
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
        expect(response.fatal).toBe(false);
        expect(response.expired).toBe(false);
    });

    it("marks a 419 expired rather than a validation failure", async () => {
        const { request, pending } = await dispatch("/c", "post", { key: "1", column: "n", value: 1 });

        request.respond(419, { message: "CSRF token mismatch." });

        const response = await pending;

        expect(response.ok).toBe(false);
        expect(response.expired).toBe(true);
        expect(response.fatal).toBe(true);
    });

    it("marks a non-422 failure fatal without calling it expired", async () => {
        const { request, pending } = await dispatch("/c", "post", { key: "1", column: "n", value: 1 });

        request.respond(500, {});

        const response = await pending;

        expect(response.fatal).toBe(true);
        expect(response.expired).toBe(false);
    });

    it("resolves rather than throwing when the network dies", async () => {
        const { request, pending } = await dispatch("/c", "post", { key: "1", column: "n", value: 1 });

        request.fail();

        const response = await pending;

        expect(response.ok).toBe(false);
        expect(response.fatal).toBe(true);
    });
});

describe("useCellEdit", () => {
    function setup(serverValue: unknown = false) {
        const source = ref(serverValue);
        const onFailure = vi.fn();
        const cell = useCellEdit<unknown>({
            endpoint: { url: "/tasks/cell" },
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
        expect(onFailure).toHaveBeenCalledWith({ message: "Nope.", spokenByServer: false, expired: false, throttled: false });
    });

    it("reports a 419 as expired, and still rolls the cell back", async () => {
        const captured = stubXhr();

        const { cell, onFailure } = setup(false);
        cell.commit(true);

        await settle();
        captured[0]!.respond(419, { message: "CSRF token mismatch." });

        await vi.waitFor(() => expect(cell.pending.value).toBe(false));

        // D3's rollback semantics are unchanged by the expiry path: the value
        // never reached the server, so the cell must not keep showing it.
        expect(cell.value.value).toBe(false);
        expect(onFailure).toHaveBeenCalledWith(
            expect.objectContaining({ expired: true, spokenByServer: false }),
        );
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
        expect(onFailure).toHaveBeenCalledWith({ message: "Nope.", spokenByServer: true, expired: false, throttled: false });
    });

    it("never dispatches when the column is disabled", async () => {
        const captured = stubXhr();

        const cell = useCellEdit<unknown>({
            endpoint: { url: "/tasks/cell", disabled: true },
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
