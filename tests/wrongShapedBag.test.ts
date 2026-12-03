import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ toastError: vi.fn() }));

vi.mock("vue-sonner", () => ({ toast: { error: hoisted.toastError } }));

import { toastRefusedCall } from "@/composables/orielErrors";
import { inlineEffects, inlineNotifications, resetInlineBag } from "@/lib/inlineBag";
import type { NonVisitResult } from "@/lib/nonVisit";
import { decodeWrite } from "@/lib/nonVisitWrite";

/**
 * A write's answer carries the toast and effects under `oriel`. A wrong shaped bag (a string for
 * the list, an entry that is not an object, an id that is not text) speaks nothing and throws
 * nothing, so the write's own failure message stands (ADR-0002's tolerance).
 */
const GOOD_NOTIFICATION = { id: "n1", title: "Saved", status: "success" };
const GOOD_EFFECT = { id: "e1", type: "event", name: "saved" };

const WRONG: [string, unknown][] = [
    ["a string", "notifications"],
    ["a number", 7],
    ["null", null],
    ["a list", [GOOD_NOTIFICATION]],
    ["a notification list that is a string", { notifications: "abc" }],
    ["a notification list that is an object", { notifications: { id: "n1" } }],
    ["notifications that are not objects", { notifications: ["x", 3, null, [GOOD_NOTIFICATION]] }],
    ["a notification whose id is not text", { notifications: [{ id: 5, title: "Saved" }] }],
    ["a notification whose title is not text", { notifications: [{ id: "n1", title: { text: "Saved" } }] }],
    ["an effect list that is a string", { effects: "close-modal" }],
    ["an effect without a type", { effects: [{ id: "e1" }] }],
    ["an effect whose id is not text", { effects: [{ id: 1, type: "event" }] }],
];

beforeEach(() => {
    resetInlineBag();
    hoisted.toastError.mockClear();
});

describe("the bag a write answers with", () => {
    it.each(WRONG)("reads %s as no bag", (_shape, oriel) => {
        expect(decodeWrite({ ok: true, data: { oriel } } as NonVisitResult).oriel).toBeUndefined();
        expect(decodeWrite({ ok: false, failure: { kind: "validation", status: 422, body: { errors: { a: ["Bad."] }, oriel } } } as NonVisitResult, ["a"]).oriel).toBeUndefined();
    });

    it("keeps the well formed entries beside a malformed one, and drops the empty list", () => {
        const decoded = decodeWrite({ ok: true, data: { oriel: { notifications: ["x", GOOD_NOTIFICATION], effects: [{ id: 1 }, GOOD_EFFECT] } } } as NonVisitResult).oriel;

        expect(decoded).toEqual({ notifications: [GOOD_NOTIFICATION], effects: [GOOD_EFFECT] });
        expect(decodeWrite({ ok: true, data: { oriel: { notifications: [GOOD_NOTIFICATION], effects: "no" } } } as NonVisitResult).oriel).toEqual({ notifications: [GOOD_NOTIFICATION] });
    });

    it.each(WRONG)("leaves a refused call's own failure toast standing when it carries %s", (_shape, oriel) => {
        expect(toastRefusedCall({ status: 403, data: { oriel } })).toBe(false);

        expect(hoisted.toastError).toHaveBeenCalledTimes(1);
        expect(inlineNotifications().value).toEqual([]);
        expect(inlineEffects().value).toEqual([]);
    });

    it("lets a refused call's well formed bag speak alone (positive control)", () => {
        toastRefusedCall({ status: 403, data: { oriel: { notifications: [GOOD_NOTIFICATION] } } });

        expect(hoisted.toastError).not.toHaveBeenCalled();
        expect(inlineNotifications().value).toEqual([GOOD_NOTIFICATION]);
    });
});
