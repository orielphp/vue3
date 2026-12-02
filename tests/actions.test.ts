import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The adapter fires through the Inertia router; stub it so tests stay hermetic
// and can observe the visit calls.
const visit = vi.fn();

vi.mock("@inertiajs/vue3", () => ({
    router: {
        visit: (...args: unknown[]) => visit(...args),
    },
}));

import OrielAction from "@/components/OrielAction.vue";
import type { OrielNode } from "@/index";
import { installConsoleGuard } from "./console-guard";

const spies = installConsoleGuard();

// An action receives its raw wire node, so its props arrive under node.props rather than as flat
// component props.
function actionNode(props: Record<string, unknown>, children?: OrielNode[]): OrielNode {
    return { type: "action", props, children };
}

beforeEach(() => {
    visit.mockReset();
});

afterEach(() => {
    document.body.querySelectorAll('[data-slot^="alert-dialog"]').forEach((node) => node.remove());
});

describe("OrielAction adapter", () => {
    it("posts to the action url on click, defaulting the method to post", async () => {
        const wrapper = mount(OrielAction, { props: { node: actionNode({ label: "Go", action: "/do" }) } });

        await wrapper.get("button").trigger("click");

        expect(visit).toHaveBeenCalledOnce();
        expect(visit.mock.calls[0]?.[0]).toBe("/do");
        expect(visit.mock.calls[0]?.[1]).toMatchObject({ method: "post", preserveScroll: true });
    });

    it("uses the wire method when it is not the default", async () => {
        const wrapper = mount(OrielAction, { props: { node: actionNode({ label: "Del", action: "/x", method: "delete" }) } });

        await wrapper.get("button").trigger("click");

        expect(visit.mock.calls[0]?.[1]).toMatchObject({ method: "delete" });
    });

    it("navigates for a url action and opens a new tab when requested", async () => {
        const open = vi.spyOn(window, "open").mockImplementation(() => null);

        const nav = mount(OrielAction, { props: { node: actionNode({ label: "Docs", url: "/docs" }) } });
        await nav.get("button").trigger("click");
        expect(visit).toHaveBeenCalledWith("/docs", expect.objectContaining({ onHttpException: expect.any(Function) }));

        visit.mockClear();
        const newTab = mount(OrielAction, { props: { node: actionNode({ label: "Docs", url: "/docs", urlInNewTab: true }) } });
        await newTab.get("button").trigger("click");
        expect(visit).not.toHaveBeenCalled();
        expect(open).toHaveBeenCalledWith("/docs", "_blank", "noopener");

        open.mockRestore();
    });

    // v5 draws a url action as an href, which the browser follows wherever it points. A visit cannot
    // reach another origin (it would carry the XSRF header and fail on CORS), and a same origin url
    // that answers with no Inertia page (a download, a plain route) would draw Inertia's error dialog.
    it("follows a same tab url as an href would when it leaves the origin or answers with no Inertia page", async () => {
        const assign = vi.fn();
        const location = window.location;
        Object.defineProperty(window, "location", { configurable: true, value: { ...location, href: location.href, origin: location.origin, assign } });

        try {
            const away = mount(OrielAction, { props: { node: actionNode({ label: "Docs", url: "https://docs.example.com/x" }) } });
            await away.get("button").trigger("click");
            expect(visit).not.toHaveBeenCalled();
            expect(assign).toHaveBeenCalledWith("https://docs.example.com/x");

            assign.mockClear();
            const home = mount(OrielAction, { props: { node: actionNode({ label: "File", url: "/files/1" }) } });
            await home.get("button").trigger("click");
            const options = visit.mock.calls[0]![1] as { onHttpException: (response: { status: number; headers: Record<string, string> }) => boolean | void };

            // An Inertia error page stays Inertia's to draw.
            expect(options.onHttpException({ status: 403, headers: { "x-inertia": "true" } })).not.toBe(false);
            expect(assign).not.toHaveBeenCalled();

            expect(options.onHttpException({ status: 200, headers: { "content-type": "text/csv" } })).toBe(false);
            expect(assign).toHaveBeenCalledWith("/files/1");
        } finally {
            Object.defineProperty(window, "location", { configurable: true, value: location });
        }
    });

    it("does not fire while disabled", async () => {
        const wrapper = mount(OrielAction, { props: { node: actionNode({ label: "Go", action: "/do", disabled: true }) } });

        expect(wrapper.get("button").attributes("disabled")).toBeDefined();
        await wrapper.get("button").trigger("click");

        expect(visit).not.toHaveBeenCalled();
    });

    it("disables the button while a request is in flight", async () => {
        visit.mockImplementation((_url: string, options: { onStart: () => void }) => {
            options.onStart();
        });

        const wrapper = mount(OrielAction, { props: { node: actionNode({ label: "Go", action: "/do" }) } });
        await wrapper.get("button").trigger("click");

        expect(wrapper.get("button").attributes("disabled")).toBeDefined();
    });

    it("maps supported colors to button variants", () => {
        const danger = mount(OrielAction, { props: { node: actionNode({ label: "x", action: "/x", color: "danger" }) } });
        expect(danger.get("button").attributes("class")).toContain("destructive");

        const gray = mount(OrielAction, { props: { node: actionNode({ label: "x", action: "/x", color: "gray" }) } });
        expect(gray.get("button").attributes("class")).toContain("secondary");
    });

    it("maps an extended-palette color to a solid surface override", () => {
        const wrapper = mount(OrielAction, { props: { node: actionNode({ label: "x", action: "/x", color: "success" }) } });

        const button = wrapper.get("button");
        expect(button.classes()).toContain("bg-success");
        expect(button.classes()).toContain("text-success-foreground");
        expect(button.classes()).not.toContain("bg-primary");
    });

    it("falls back to the default variant and warns on an unknown color", () => {
        const wrapper = mount(OrielAction, { props: { node: actionNode({ label: "x", action: "/x", color: "chartreuse" }) } });

        expect(wrapper.get("button").classes()).toContain("bg-primary");
        expect(spies.warn).toHaveBeenCalledOnce();
        expect(spies.warn.mock.calls[0]?.[0]).toContain("chartreuse");
        spies.warn.mockClear();
    });
});

describe("OrielAction confirmation", () => {
    // Confirmation is a bare marker; its chrome lives in the unified modal prop.
    const confirmNode = () =>
        actionNode({
            label: "Reset",
            action: "/reset",
            modal: {
                heading: "Reset demo data?",
                description: "This cannot be undone.",
                submitLabel: "Reset",
                cancelLabel: "Keep data",
            },
            confirm: true,
        });

    it("opens a dialog on click without firing", async () => {
        const wrapper = mount(OrielAction, { props: { node: confirmNode() }, attachTo: document.body });

        await wrapper.get("button").trigger("click");
        await flushPromises();

        expect(visit).not.toHaveBeenCalled();
        expect(document.body.querySelector('[data-slot="alert-dialog-content"]')).not.toBeNull();
        expect(document.body.querySelector('[data-slot="alert-dialog-title"]')?.textContent).toContain("Reset demo data?");

        wrapper.unmount();
    });

    it("closes the dialog and fires nothing when cancelled", async () => {
        const wrapper = mount(OrielAction, { props: { node: confirmNode() }, attachTo: document.body });

        await wrapper.get("button").trigger("click");
        await flushPromises();

        (document.body.querySelector('[data-slot="alert-dialog-cancel"]') as HTMLElement).click();
        await flushPromises();

        expect(document.body.querySelector('[data-slot="alert-dialog-content"]')).toBeNull();
        expect(wrapper.get("button").attributes("aria-expanded")).toBe("false");
        expect(visit).not.toHaveBeenCalled();

        wrapper.unmount();
    });

    it("posts the action when confirmed", async () => {
        const wrapper = mount(OrielAction, { props: { node: confirmNode() }, attachTo: document.body });

        await wrapper.get("button").trigger("click");
        await flushPromises();

        (document.body.querySelector('[data-slot="alert-dialog-action"]') as HTMLElement).click();
        await flushPromises();

        expect(visit).toHaveBeenCalledOnce();
        expect(visit.mock.calls[0]?.[0]).toBe("/reset");

        wrapper.unmount();
    });
});

// The author's raw attribute bag on the trigger: no filtering, escaping or allow-listing, so an
// arbitrary key passing through untouched is the channel working.
describe("OrielAction extraAttributes (ADR-0085)", () => {
    it("reaches the plain trigger", () => {
        const wrapper = mount(OrielAction, {
            props: { node: actionNode({ label: "Go", action: "/do", extraAttributes: { "data-testid": "archive-trigger", onclick: "track()" } }) },
        });

        const button = wrapper.get("button");
        expect(button.attributes("data-testid")).toBe("archive-trigger");
        expect(button.attributes("onclick")).toBe("track()");
    });

    it("reaches the confirming trigger the same way", async () => {
        const wrapper = mount(OrielAction, {
            props: {
                node: actionNode({
                    label: "Reset",
                    action: "/reset",
                    modal: { heading: "Reset demo data?" },
                    confirm: true,
                    extraAttributes: { "data-testid": "archive-trigger" },
                }),
            },
            attachTo: document.body,
        });

        expect(wrapper.get("button").attributes("data-testid")).toBe("archive-trigger");

        wrapper.unmount();
    });

    it("merges an author class with the button's own surface classes rather than replacing them", () => {
        const wrapper = mount(OrielAction, {
            props: { node: actionNode({ label: "Go", action: "/do", extraAttributes: { class: "author-flag" } }) },
        });

        const classes = wrapper.get("button").classes();
        expect(classes).toContain("author-flag");
        expect(classes).toContain("bg-primary");
    });

    // The collision rule (see fields/OrielFieldFrame.vue): the author's key wins, because
    // extraAttributes is v-bound last and mergeProps keeps the later argument for a plain key. The
    // cost is real: an author can turn off the component's own `disabled`.
    it("wins a collision against the component's own disabled and aria-label bindings", () => {
        const wrapper = mount(OrielAction, {
            props: {
                node: actionNode({
                    label: "Go",
                    action: "/do",
                    disabled: true,
                    extraAttributes: { disabled: false, "aria-label": "hijacked" },
                }),
            },
        });

        const button = wrapper.get("button");
        expect(button.attributes("disabled")).toBeUndefined();
        expect(button.attributes("aria-label")).toBe("hijacked");
    });

    it("changes nothing when the node carries no extraAttributes bag", () => {
        const withoutBag = mount(OrielAction, { props: { node: actionNode({ label: "Go", action: "/do" }) } });
        const explicitEmpty = mount(OrielAction, { props: { node: actionNode({ label: "Go", action: "/do", extraAttributes: {} }) } });

        expect(withoutBag.get("button").html()).toBe(explicitEmpty.get("button").html());
    });
});

// Vue reuses an action's instance when its position gets another node (row actions keyed by index,
// a keyless tree child): what it posts must follow the node it now draws, as its label does.
describe("OrielAction reused for another node", () => {
    it("posts the action, method and sealed arguments of the node it now draws", async () => {
        const wrapper = mount(OrielAction, { props: { node: actionNode({ label: "Archive", action: "/archive", arguments: "sealed-a" }) } });

        await wrapper.setProps({ node: actionNode({ label: "Unarchive", action: "/unarchive", method: "patch", arguments: "sealed-b" }) });
        await wrapper.get("button").trigger("click");

        expect(wrapper.get("button").text()).toContain("Unarchive");
        expect(visit.mock.calls[0]?.[0]).toBe("/unarchive");
        expect(visit.mock.calls[0]?.[1]).toMatchObject({ method: "patch", data: { _oriel_arguments: "sealed-b" } });
    });

    it("follows the url of the node it now draws", async () => {
        const wrapper = mount(OrielAction, { props: { node: actionNode({ label: "Open", url: "/first" }) } });

        await wrapper.setProps({ node: actionNode({ label: "Open", url: "/second" }) });
        await wrapper.get("button").trigger("click");

        expect(visit.mock.calls[0]?.[0]).toBe("/second");
    });
});
