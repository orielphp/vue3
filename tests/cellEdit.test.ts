import { beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";
import { postCellEdit, resolveCellEditUrl } from "@/lib/cellEdit";
import { inlineNotifications, resetInlineBag } from "@/lib/inlineBag";
import { useCellEdit } from "@/composables/orielCellEdit";

// ADR-0033 D1/D3/D4/D5: the non-navigating edit dispatch, its optimistic
// rollback, and the sequence guard that makes optimism safe.

function jsonResponse(status: number, body: unknown): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: () => Promise.resolve(body),
    } as unknown as Response;
}

/** Resolves the fetch mock on demand so a test can control ordering. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => {
        resolve = r;
    });

    return { promise, resolve };
}

beforeEach(() => {
    resetInlineBag();
    vi.restoreAllMocks();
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
    it("posts the ADR-0033 D2 payload as JSON", async () => {
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { cell: { value: true } }));
        vi.stubGlobal("fetch", fetchMock);

        await postCellEdit("/tasks/cell", "post", { key: "1", column: "done", value: true });

        const [url, init] = fetchMock.mock.calls[0]!;
        expect(url).toBe("/tasks/cell");
        expect(init.method).toBe("POST");
        expect(JSON.parse(init.body)).toEqual({ key: "1", column: "done", value: true });
        expect(init.headers.Accept).toBe("application/json");
    });

    it("honours a non-default method", async () => {
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, {}));
        vi.stubGlobal("fetch", fetchMock);

        await postCellEdit("/tasks/cell", "patch", { key: "1", column: "n", value: "x" });

        expect(fetchMock.mock.calls[0]![1].method).toBe("PATCH");
    });

    it("reads the column's message out of a 422 error bag", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(jsonResponse(422, { message: "fallback", errors: { estimate: ["Too big."] } })),
        );

        const response = await postCellEdit("/c", "post", { key: "1", column: "estimate", value: 200 });

        expect(response.ok).toBe(false);
        expect(response.error).toBe("Too big.");
        expect(response.fatal).toBe(false);
    });

    it("marks a non-422 failure fatal", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(500, {})));

        expect((await postCellEdit("/c", "post", { key: "1", column: "n", value: 1 })).fatal).toBe(true);
    });

    it("resolves rather than throwing when the network dies", async () => {
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));

        const response = await postCellEdit("/c", "post", { key: "1", column: "n", value: 1 });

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
        const gate = deferred<Response>();
        vi.stubGlobal("fetch", vi.fn().mockReturnValue(gate.promise));

        const { cell } = setup(false);
        cell.commit(true);

        // Optimistic: the cell reads true before the server has answered.
        expect(cell.value.value).toBe(true);
        expect(cell.pending.value).toBe(true);

        gate.resolve(jsonResponse(200, { cell: { value: true } }));
        await nextTick();
        await Promise.resolve();
        await Promise.resolve();

        expect(cell.pending.value).toBe(false);
        expect(cell.value.value).toBe(true);
    });

    it("rolls back to the pre-commit value and reports the failure", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(jsonResponse(422, { errors: { done: ["Nope."] } })),
        );

        const { cell, onFailure } = setup(false);
        cell.commit(true);
        expect(cell.value.value).toBe(true);

        await vi.waitFor(() => expect(cell.pending.value).toBe(false));

        expect(cell.value.value).toBe(false);
        expect(onFailure).toHaveBeenCalledWith("Nope.", false);
    });

    it("takes the server's re-serialized cell over the optimistic value", async () => {
        // This is what keeps a server-computed decoration honest: the client
        // cannot derive a badge colour from a closure that lives on the server.
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(200, { cell: { value: "DONE" } })));

        const { cell } = setup("todo");
        cell.commit("done");

        await vi.waitFor(() => expect(cell.pending.value).toBe(false));

        expect(cell.value.value).toBe("DONE");
    });

    it("settles on the latest edit when two responses arrive out of order", async () => {
        const first = deferred<Response>();
        const second = deferred<Response>();
        vi.stubGlobal("fetch", vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise));

        const { cell } = setup("a");
        cell.commit("b");
        cell.commit("c");

        // The SECOND request answers first, then the stale first one lands.
        second.resolve(jsonResponse(200, { cell: { value: "c" } }));
        await vi.waitFor(() => expect(cell.value.value).toBe("c"));

        first.resolve(jsonResponse(200, { cell: { value: "b" } }));
        await vi.waitFor(() => expect(cell.pending.value).toBe(false));

        // Without the sequence guard the stale "b" would win here.
        expect(cell.value.value).toBe("c");
    });

    it("does not roll back a superseded edit when the stale response failed", async () => {
        const first = deferred<Response>();
        const second = deferred<Response>();
        vi.stubGlobal("fetch", vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise));

        const { cell } = setup("a");
        cell.commit("b");
        cell.commit("c");

        second.resolve(jsonResponse(200, { cell: { value: "c" } }));
        await vi.waitFor(() => expect(cell.value.value).toBe("c"));

        first.resolve(jsonResponse(422, { errors: { done: ["stale"] } }));
        await vi.waitFor(() => expect(cell.pending.value).toBe(false));

        expect(cell.value.value).toBe("c");
    });

    it("pushes an inline notification bag into the shared store", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValue(
                jsonResponse(422, {
                    errors: { done: ["Nope."] },
                    oriel: { notifications: [{ id: "n1", title: "Could not save", status: "danger" }] },
                }),
            ),
        );

        const { cell, onFailure } = setup(false);
        cell.commit(true);

        await vi.waitFor(() => expect(cell.pending.value).toBe(false));

        expect(inlineNotifications().value).toHaveLength(1);
        expect(inlineNotifications().value[0]!.title).toBe("Could not save");
        // The server spoke, so the cell must not raise a second, duplicate toast.
        expect(onFailure).toHaveBeenCalledWith("Nope.", true);
    });

    it("never dispatches when the column is disabled", () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);

        const cell = useCellEdit<unknown>({
            endpoint: { url: "/tasks/cell", disabled: true },
            rowKey: "1",
            column: "done",
            serverValue: () => false,
        });

        cell.commit(true);

        expect(fetchMock).not.toHaveBeenCalled();
        expect(cell.value.value).toBe(false);
    });

    it("re-seeds from a re-serialized envelope, but not mid-flight", async () => {
        const gate = deferred<Response>();
        vi.stubGlobal("fetch", vi.fn().mockReturnValue(gate.promise));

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

        gate.resolve(jsonResponse(200, { cell: { value: "c" } }));
        await vi.waitFor(() => expect(cell.pending.value).toBe(false));
    });

    it("restores the settled value on revert", () => {
        vi.stubGlobal("fetch", vi.fn());

        const { cell } = setup("original");
        cell.value.value = "half-typed";

        cell.revert();

        expect(cell.value.value).toBe("original");
    });
});
