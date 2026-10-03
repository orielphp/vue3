import { router } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@inertiajs/vue3")>()),
    usePage: () => ({ props: {} }),
}));

vi.mock("vue-sonner", () => ({ toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { tolerantPairs } from "@/composables/orielAsyncOptions";
import { parseJson, stringifyJson } from "@/lib/json";
import { getJson, sendJson } from "@/lib/nonVisit";
import { consumeOptionResults, registerOptionResult, resetOptionResults, type CreatedOptionPair } from "@/lib/optionResults";
import { installConsoleGuard } from "./console-guard";
import { settle, stubXhr } from "./xhr-stub";

installConsoleGuard();

/**
 * With the host's `preserve_big_integers` on, Inertia revives an integer past 2^53 in a page prop
 * as a BigInt. These pin each boundary where such a value leaves or re-enters the renderer, with
 * keys either side of the line: 2^53 + 1, which a Number rounds, and PHP_INT_MAX - 1.
 */
const BIG = 9007199254740993n;
const BIGGER = 9223372036854775806n;
const raw = (value: bigint): unknown => (JSON as unknown as { rawJSON: (text: string) => unknown }).rawJSON(value.toString());

function installPage(preserveBigIntegers: boolean): void {
    document.querySelector("script[data-page]")?.remove();
    const script = document.createElement("script");
    script.type = "application/json";
    script.dataset.page = "app";
    script.textContent = JSON.stringify({ component: "Page", props: {}, ...(preserveBigIntegers ? { preserveBigIntegers: true } : {}) });
    document.head.appendChild(script);
}

beforeEach(() => installPage(true));

afterEach(() => {
    vi.unstubAllGlobals();
    document.querySelector("script[data-page]")?.remove();
});

describe("the JSON helper", () => {
    it("writes a BigInt as the JSON number it was, with every digit", () => {
        expect(stringifyJson({ key: BIG, keys: [BIGGER, 7], name: "a" })).toBe('{"key":9007199254740993,"keys":[9223372036854775806,7],"name":"a"}');
    });

    it("reads an integer a Number would round as the exact BigInt, and leaves every other number alone", () => {
        expect(parseJson('{"key":9007199254740993,"max":9223372036854775806,"safe":9007199254740991,"float":1e20,"half":0.5,"name":"9007199254740993"}')).toEqual({
            key: BIG,
            max: BIGGER,
            safe: 9007199254740991,
            float: 1e20,
            half: 0.5,
            name: "9007199254740993",
        });
    });
});

describe("a page whose host leaves preserve_big_integers off", () => {
    it("reads an unsafe integer as Inertia does, a rounded number, because a BigInt in state would throw in Inertia's own serializer", () => {
        installPage(false);

        expect(parseJson('{"key":9007199254740993,"safe":7}')).toEqual({ key: 9007199254740992, safe: 7 });
    });

    it("reads it as the exact BigInt the moment the page declares the option, the positive control", () => {
        installPage(true);

        expect(parseJson('{"key":9007199254740993}')).toEqual({ key: BIG });
    });

    it("reads a number as a number when the page has no initial script at all", () => {
        document.querySelector("script[data-page]")?.remove();

        expect(parseJson('{"key":9007199254740993}')).toEqual({ key: 9007199254740992 });
    });
});

describe("the non-visit seam", () => {
    it("sends a body holding a BigInt as JSON numbers with every digit, where it used to throw and read as offline", async () => {
        const captured = stubXhr();
        const pending = sendJson("patch", "/projects/1/cell", { key: "9007199254740995", column: "owner_id", value: BIG });

        await settle();

        expect(captured).toHaveLength(1);
        expect(captured[0]!.body).toBe('{"key":"9007199254740995","column":"owner_id","value":9007199254740993}');
        expect(captured[0]!.headers["Content-Type"]).toBe("application/json");

        captured[0]!.respond(200, { cell: { value: raw(BIG) } });

        expect(await pending).toEqual({ ok: true, data: { cell: { value: BIG } } });
    });

    it("sends the same digits off the page origin, where fetch carries the body", async () => {
        const fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
        vi.stubGlobal("fetch", fetchMock);

        await sendJson("post", "https://other.example/save", { value: BIGGER });

        const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];

        expect(init.body).toBe('{"value":9223372036854775806}');
        expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
    });

    it("reads an options answer's keys past 2^53 exactly", async () => {
        const captured = stubXhr();
        const pending = getJson("/projects/options/owner_id/9007199254740995?search=");

        await settle();
        captured[0]!.respond(200, [{ value: raw(BIG), label: "Ada" }, { value: raw(BIGGER), label: "Grace" }]);

        expect(await pending).toEqual({ ok: true, data: [{ value: BIG, label: "Ada" }, { value: BIGGER, label: "Grace" }] });
    });
});

describe("an option keyed past 2^53", () => {
    beforeEach(() => resetOptionResults());

    it("survives the async options pairs, where it used to be dropped as malformed", () => {
        expect(tolerantPairs([{ value: BIG, label: "Ada" }])).toEqual([{ value: BIG, label: "Ada" }]);
    });

    it("reaches the select that created it", () => {
        const created: CreatedOptionPair[] = [];

        registerOptionResult("token-big-1", { created: (pair) => created.push(pair), updated: () => {} });
        consumeOptionResults([{ token: "token-big-1", value: BIG, label: "Ada" }], "created");

        expect(created).toEqual([{ token: "token-big-1", value: BIG, label: "Ada" }]);
    });
});

describe("a form holding a BigInt", () => {
    function ownerForm(): OrielNode {
        return {
            type: "form",
            props: { action: "/projects/9007199254740995", method: "put", submitLabel: "Save" },
            children: [
                {
                    type: "select",
                    props: {
                        name: "owner_id",
                        label: "Owner",
                        searchable: true,
                        default: BIG,
                        options: [
                            { value: BIG, label: "Ada" },
                            { value: BIGGER, label: "Grace" },
                        ],
                    },
                },
            ],
        };
    }

    it("draws the selected option's label and submits the exact key", async () => {
        const bodies: unknown[] = [];

        vi.spyOn(router, "visit").mockImplementation((_url, options) => {
            bodies.push(structuredClone(options?.data));
        });

        const wrapper = mount(OrielNodeRenderer, { props: { node: ownerForm() }, attachTo: document.body });

        await flushPromises();

        expect((wrapper.get("[data-oriel-select] input").element as HTMLInputElement).value).toBe("Ada");

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(bodies).toEqual([{ owner_id: BIG }]);

        wrapper.unmount();
    });
});

describe("a choice field keyed past 2^53", () => {
    const options = [
        { value: BIG, label: "Ada" },
        { value: BIGGER, label: "Grace" },
    ];

    it.each([
        ["hidden", { default: BIG }],
        ["radio", { default: BIG, options }],
        ["toggle-buttons", { default: BIG, options }],
        ["checkbox-list", { default: [BIG], options }],
    ])("draws a %s holding a BigInt without a prop warning, and submits the exact key", async (type, props) => {
        const bodies: unknown[] = [];

        vi.spyOn(router, "visit").mockImplementation((_url, visit) => {
            bodies.push(visit?.data);
        });

        const wrapper = mount(OrielNodeRenderer, {
            props: { node: { type: "form", props: { action: "/projects", submitLabel: "Save" }, children: [{ type, props: { name: "owner_id", label: "Owner", ...props } }] } },
            attachTo: document.body,
        });

        await flushPromises();

        if (type !== "hidden") {
            expect(wrapper.findAll('[role="radio"][data-state="checked"], [role="checkbox"][data-state="checked"], [data-state="on"]')).toHaveLength(1);
        }

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(bodies).toEqual([{ owner_id: props.default }]);

        wrapper.unmount();
    });
});
