import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Core ADR-0008 amendment 2026-12-01: a url from the wire whose scheme the browser resolves to
// javascript:, data: or vbscript: is neither followed nor drawn as an href.
const hoisted = vi.hoisted(() => ({ visit: vi.fn(), get: vi.fn(), post: vi.fn(), open: vi.fn(), assign: vi.fn() }));

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const { makeStubForm } = await import("./oriel-form-stub");
    const { defineComponent, h } = await import("vue");

    return {
        ...(await importOriginal<typeof import("@inertiajs/vue3")>()),
        router: { visit: hoisted.visit, get: hoisted.get, post: hoisted.post },
        usePage: () => ({ url: "/", props: {} }),
        useForm: (method: string, url: string, data: Record<string, unknown>) => makeStubForm(method, url, data),
        Link: defineComponent({ props: { href: String }, setup: (props, { slots, attrs }) => () => h("a", { ...attrs, href: props.href }, slots.default?.()) }),
    };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { tolerantGroups } from "@/composables/orielGlobalSearch";
import { isScriptUrl, navigableUrl } from "@/lib/navigableUrl";
import { consoleSpies } from "./console-guard";

// A refused url warns in development, naming its member: the allowance, asserted where it is expected.
const refused = (member: string) => `${member} was given a script url`;

function expectWarnings(...messages: string[]): void {
    expect(consoleSpies.warn.mock.calls.map((call) => String(call[0]))).toEqual(messages.map((message) => expect.stringContaining(message)));
    consoleSpies.warn.mockClear();
}

const draw = (node: OrielNode) => mount(OrielNodeRenderer, { props: { node } });

beforeEach(() => {
    for (const spy of Object.values(hoisted)) {
        spy.mockReset();
    }

    vi.stubGlobal("open", hoisted.open);
    vi.spyOn(window.location, "assign").mockImplementation(hoisted.assign);
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("isScriptUrl", () => {
    it.each([
        "javascript:alert(1)",
        "JavaScript:alert(1)",
        " javascript:alert(1)",
        "\x01\x1fjavascript:alert(1)",
        "java\tscript:alert(1)",
        "java\nscript:alert(1)",
        "jav\r\nascript:alert(1)",
        "JAVASCRIPT:alert(1)",
        "data:text/html,<script>alert(1)</script>",
        "DATA:image/svg+xml,<svg/>",
        "vbscript:msgbox(1)",
        "VbScript:msgbox(1)",
        // The parser rejects it, so it cannot be followed; its spelling still names a refused scheme.
        "javascript://[",
    ])("refuses %j", (url) => {
        expect(isScriptUrl(url)).toBe(true);
    });

    it.each([
        "/orders/1",
        "orders/1",
        "../up",
        "?page=2",
        "#section",
        "//cdn.example.com/a",
        "http://example.com",
        "https://example.com/javascript:x",
        "mailto:ada@example.com",
        "tel:+15550100",
        "sms:+15550100",
        "myapp://open/1",
        "/redirect?to=javascript:alert(1)",
        "javascriptx:alert(1)",
        "https://exa mple.com",
        "",
    ])("passes %j", (url) => {
        expect(isScriptUrl(url)).toBe(false);
    });

    it("returns a passing url unchanged and undefined for a refused one, warning once in development with the member named", () => {
        expect(navigableUrl("/a", "m")).toBe("/a");
        expect(navigableUrl(undefined, "m")).toBeUndefined();
        expect(navigableUrl("javascript:once()", 'action "Go"')).toBeUndefined();
        expect(navigableUrl("javascript:once()", 'action "Go"')).toBeUndefined();

        expect(consoleSpies.warn).toHaveBeenCalledOnce();
        expect(consoleSpies.warn).toHaveBeenCalledWith(expect.stringContaining('action "Go"'));
        consoleSpies.warn.mockClear();
    });
});

describe("url actions", () => {
    const action = (props: Record<string, unknown>): OrielNode => ({ type: "action", props: { label: "Go", ...props } });

    it("follows nothing for a script url in the same tab, in a new tab or as the action, and follows a real one", async () => {
        for (const props of [{ url: "javascript:alert(1)" }, { url: " data:text/html,x", urlInNewTab: true }, { action: "javascript:alert(1)" }]) {
            await draw(action(props)).get("button").trigger("click");
        }

        expect(hoisted.visit).not.toHaveBeenCalled();
        expect(hoisted.open).not.toHaveBeenCalled();
        expect(hoisted.assign).not.toHaveBeenCalled();
        expect(consoleSpies.warn).toHaveBeenCalledWith(expect.stringContaining('action "Go"'));
        consoleSpies.warn.mockClear();

        await draw(action({ url: "/docs" })).get("button").trigger("click");
        await draw(action({ url: "https://example.com/docs", urlInNewTab: true })).get("button").trigger("click");

        expect(hoisted.visit).toHaveBeenCalledWith("/docs", expect.anything());
        expect(hoisted.open).toHaveBeenCalledWith("https://example.com/docs", "_blank", "noopener");
    });
});

describe("table urls", () => {
    const table = (rows: unknown[], columns: unknown[] = [{ key: "name", label: "Name" }]): OrielNode => ({
        type: "table",
        props: { id: "t", columns, rows, pagination: { page: 1, perPage: 10, total: rows.length, lastPage: 1, pageOptions: [10] } },
    });

    it("draws a row with a script recordUrl with no anchor and visits nothing on its click, beside a real row link", async () => {
        const wrapper = draw(table([{ _key: "1", name: "Bad", _url: "javascript:alert(1)" }, { _key: "2", name: "Good", _url: "/members/2" }]));
        const rows = wrapper.findAll('[data-slot="table-row"]');

        expect(rows[1]!.find("a").exists()).toBe(false);
        expect(rows[2]!.get("a").attributes("href")).toBe("/members/2");

        await rows[1]!.get("td").trigger("click");
        expect(hoisted.visit).not.toHaveBeenCalled();
        expect(hoisted.open).not.toHaveBeenCalled();
        expectWarnings(refused("recordUrl"));
    });

    it("draws a column url and a per record cell url with a script scheme as plain cells", () => {
        const wrapper = draw(
            table(
                [{ _key: "1", name: "Ada", site: { value: "Site", url: "vbscript:x" }, home: "Home" }],
                [{ key: "name", label: "Name", url: "data:text/html,{key}" }, { key: "site", label: "Site", urlPerRecord: true }, { key: "home", label: "Home", url: "/home/{key}" }],
            ),
        );

        expect(wrapper.findAll('[data-slot="table-cell-link"]').map((link) => link.attributes("href"))).toEqual(["/home/1"]);
        expectWarnings(refused('column "name"'), refused('column "site"'));
    });
});

describe("global search", () => {
    it("drops a result whose url is a script url and a url action with nothing else to do, and keeps a mutating action without its url", () => {
        const groups = tolerantGroups({
            groups: [{
                label: "Orders",
                results: [
                    { title: "Bad", url: "javascript:alert(1)" },
                    {
                        title: "Good",
                        url: "/orders/2",
                        actions: [{ label: "Evil", url: "data:text/html,x" }, { label: "Ship", url: "javascript:x", action: "/orders/2/ship" }, { label: "Open", url: "/orders/2/edit" }],
                    },
                ],
            }],
        });

        expect(groups[0]!.results.map((result) => result.title)).toEqual(["Good"]);
        expect(groups[0]!.results[0]!.actions).toEqual([{ label: "Ship", action: "/orders/2/ship" }, { label: "Open", url: "/orders/2/edit" }]);
        expectWarnings(refused('global search result "Bad"'), refused('global search action "Evil"'), refused('global search action "Ship"'), "returned 2 malformed entries");
    });
});

describe("links drawn from a node", () => {
    it("draws an entry and a stat with a script url unlinked, beside linked ones", () => {
        const bad = draw({ type: "text-entry", props: { label: "Site", value: "Shop", url: "javascript:alert(1)" } });
        const good = draw({ type: "text-entry", props: { label: "Site", value: "Shop", url: "/shop" } });

        expect(bad.find("a").exists()).toBe(false);
        expect(bad.text()).toContain("Shop");
        expect(good.get("a").attributes("href")).toBe("/shop");

        expect(draw({ type: "stat", props: { label: "Open", value: "12", url: "data:text/html,x" } }).find("a").exists()).toBe(false);
        expect(draw({ type: "stat", props: { label: "Open", value: "12", url: "/open" } }).get("a").attributes("href")).toBe("/open");
        expectWarnings(refused('entry "Site"'), refused('stat "Open"'));
    });

    it("draws a sub navigation item with a script url with no href", () => {
        const wrapper = draw({ type: "sub-navigation", props: { items: [{ label: "Bad", url: "javascript:alert(1)" }, { label: "Good", url: "/good" }] } });

        expect(wrapper.findAll('[data-slot="sub-navigation-item"]').map((item) => [item.text(), item.attributes("href")])).toEqual([["Bad", undefined], ["Good", "/good"]]);
        expectWarnings(refused('sub navigation item "Bad"'));
    });

    it("draws no cancel link for a script cancelUrl, and one for a real url", () => {
        const form = (cancelUrl: string): OrielNode => ({ type: "form", props: { action: "/p", cancelUrl, cancelLabel: "Cancel" }, children: [{ type: "text-input", props: { name: "name" } }] });

        expect(draw(form("javascript:history.back()")).find('[data-slot="form-cancel"]').exists()).toBe(false);
        expect(draw(form("/projects")).get('[data-slot="form-cancel"]').attributes("href")).toBe("/projects");
        expectWarnings(refused("form cancelUrl"));
    });
});
