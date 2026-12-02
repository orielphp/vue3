import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";

// A real-component test: the real OrielToaster, the real vendored Toaster and the real vue-sonner.
// Only usePage is stubbed, to feed the page props; nothing on the toast() to <Toaster> seam is
// mocked, so a notification present at mount must produce a real <li data-sonner-toast>. Mocking
// vue-sonner and the vendored Toaster would prove only that toast.success() was called.
const state = vi.hoisted(() => ({
    notifications: [] as Array<Record<string, unknown>>,
    visits: [] as Array<{ url: string; method?: string }>,
}));

vi.mock("@inertiajs/vue3", () => ({
    usePage: () => ({ props: { oriel: { notifications: state.notifications, toasts: { container: "Meldungen" } } } }),
    // An in-toast action fires a real Inertia visit through the shared action
    // primitive, so the router is spied rather than the action reimplemented.
    router: {
        visit: (url: string, options?: { method?: string }) => {
            state.visits.push({ url, method: options?.method });
        },
        post: (url: string) => {
            state.visits.push({ url, method: "post" });
        },
    },
}));

import OrielToaster from "@/components/OrielToaster.vue";
import { resetNotificationBookkeeping } from "@/lib/notifications";
import { consoleSpies } from "./console-guard";

// Let vue-sonner settle: the vendored Toaster subscribes on mount and appends
// toasts to a reactive list, which renders on the following ticks.
async function settle(): Promise<void> {
    await nextTick();
    await flushPromises();
    await nextTick();
    await flushPromises();
}

/**
 * Waits for vue-sonner to actually drop a dismissed toast. dismiss() marks the
 * toast inside a requestAnimationFrame and the <li> leaves on a later timeout, so
 * neither a microtask flush nor a fake-timer advance is enough; this polls in
 * real time instead, which is what the sequence genuinely needs.
 */
async function waitForToastCount(expected: number): Promise<void> {
    for (let attempt = 0; attempt < 100; attempt += 1) {
        if (renderedToasts().length === expected) {
            return;
        }

        await new Promise((resolve) => setTimeout(resolve, 10));
        await flushPromises();
    }
}

function mountToaster(props: Record<string, unknown> = {}) {
    return mount(OrielToaster, { props, attachTo: document.body });
}

function toasterList(): Element | null {
    return document.querySelector("[data-sonner-toaster]");
}

function renderedToasts(): Element[] {
    return Array.from(document.querySelectorAll("[data-sonner-toast]"));
}

beforeEach(() => {
    state.notifications = [];
    state.visits = [];
    // The module remembers each id's payload, so a later test sending the same one would be skipped.
    resetNotificationBookkeeping();
});

afterEach(() => {
    vi.useRealTimers();
});

describe("OrielToaster (real rendering)", () => {
    // The same id and payload in two tests: the second shows only when each test starts with the
    // notification bookkeeping empty.
    it.each(["first", "second"])("shows the notification an earlier test sent too (%s)", async () => {
        state.notifications = [{ id: "repeated", title: "Same payload", status: "info" }];

        mountToaster();
        await settle();

        expect(renderedToasts()).toHaveLength(1);
    });

    it("renders a real toast for a notification present at mount", async () => {
        state.notifications = [{ id: "1", title: "Message sent", body: "Thanks", status: "success" }];

        const wrapper = mountToaster();
        await settle();

        const toasts = renderedToasts();
        expect(toasts, "a toast element should render on a fresh mount").toHaveLength(1);
        expect(toasts[0]!.getAttribute("data-type")).toBe("success");
        expect(document.body.textContent).toContain("Message sent");
        expect(document.body.textContent).toContain("Thanks");

        wrapper.unmount();
    });

    it("renders a body only toast as its body alone, with no empty title line, beside a titled one as the positive control", async () => {
        state.notifications = [
            { id: "1", body: "Only the body", status: "info" },
            { id: "2", title: "Titled", body: "With a body" },
        ];

        mountToaster();
        await settle();

        const titles = renderedToasts().map((toast) => toast.querySelector("[data-title]")?.textContent);
        const bodyOnly = renderedToasts().find((toast) => toast.querySelector("[data-title]")?.textContent === "Only the body");
        const titled = renderedToasts().find((toast) => toast.querySelector("[data-title]")?.textContent === "Titled");

        expect(titles).not.toContain("");
        expect(bodyOnly!.querySelector("[data-description]")).toBeNull();
        expect(titled!.querySelector("[data-description]")!.textContent).toBe("With a body");
    });

    it("maps the Filament status vocabulary onto the rendered toast type, danger to error", async () => {
        state.notifications = [
            { id: "1", title: "Saved", status: "success" },
            { id: "2", title: "Careful", status: "warning" },
            { id: "3", title: "Failed", status: "danger" },
            { id: "4", title: "Heads up", status: "info" },
        ];

        const wrapper = mountToaster();
        await settle();

        // vue-sonner stacks newest first, so assert the multiset of rendered
        // types rather than their DOM order. danger maps to error.
        const types = renderedToasts()
            .map((el) => el.getAttribute("data-type"))
            .sort();
        expect(types).toEqual(["error", "info", "success", "warning"]);

        wrapper.unmount();
    });

    it("updates the toast in place when an id repeats with new content", async () => {
        // A repeated id replaces the toast on screen, which is what makes a predictable id worth
        // reaching for; vue-sonner keys on the id passed to it, so one toast remains.
        state.notifications = [
            { id: "dup", title: "First" },
            { id: "dup", title: "Second" },
        ];

        const wrapper = mountToaster();
        await settle();

        expect(renderedToasts()).toHaveLength(1);
        expect(document.body.textContent).toContain("Second");
        expect(document.body.textContent).not.toContain("First");

        wrapper.unmount();
    });

    it("skips an identical repeat so a resurfaced prop cannot restart the timer", async () => {
        state.notifications = [
            { id: "same", title: "Saved" },
            { id: "same", title: "Saved" },
        ];

        const wrapper = mountToaster();
        await settle();

        expect(renderedToasts()).toHaveLength(1);
        expect(document.body.textContent).toContain("Saved");

        wrapper.unmount();
    });
});

describe("the ADR-0035 notification fields", () => {
    it("does not auto-dismiss a persistent toast", async () => {
        vi.useFakeTimers();

        state.notifications = [{ id: "p", title: "Read me", duration: "persistent" }];

        const wrapper = mountToaster();
        await settle();

        expect(renderedToasts()).toHaveLength(1);

        // Well past any plausible default (vue-sonner's own is 4s, Filament's
        // 6s). The 'persistent' sentinel maps to Infinity, so no timer exists to
        // fire at all.
        vi.advanceTimersByTime(120_000);
        await settle();

        expect(renderedToasts(), "a persistent toast stays until it is dismissed").toHaveLength(1);

        wrapper.unmount();
    });

    it("auto-dismisses a toast with a finite duration", async () => {
        vi.useFakeTimers();

        state.notifications = [{ id: "t", title: "Brief", duration: 1000 }];

        const wrapper = mountToaster();
        await settle();

        expect(renderedToasts()).toHaveLength(1);

        vi.advanceTimersByTime(2000);
        await settle();

        expect(renderedToasts(), "the persistent case has to differ from the timed one").toHaveLength(0);

        wrapper.unmount();
    });

    it("renders a registered icon in place of the status glyph", async () => {
        state.notifications = [{ id: "i", title: "Saved", status: "success", icon: "circle-alert" }];

        const wrapper = mountToaster();
        await settle();

        expect(document.querySelector("[data-icon] .lucide-circle-alert")).not.toBeNull();

        wrapper.unmount();
    });

    it("colours an icon from iconColor, and from the status when it is unset", async () => {
        state.notifications = [
            { id: "c1", title: "Careful", icon: "circle-alert", iconColor: "warning" },
            { id: "c2", title: "Nope", status: "danger", iconColor: "danger" },
        ];

        const wrapper = mountToaster();
        await settle();

        const warning = document.querySelector(".lucide-circle-alert");
        // iconColor with no icon() falls back to the status's own registered
        // glyph, because vue-sonner's built-in status glyph cannot be recoloured.
        const danger = document.querySelector(".lucide-octagon-x");

        expect(warning?.getAttribute("class")).toContain("text-warning");
        expect(danger?.getAttribute("class")).toContain("text-destructive");

        wrapper.unmount();
    });

    it("tolerates an unknown icon name, leaving the status glyph to stand", async () => {
        state.notifications = [{ id: "u", title: "Saved", status: "success", icon: "not-a-real-icon" }];

        const wrapper = mountToaster();
        await settle();

        // The tolerant runtime, as applied to icons: the toast still renders and the status
        // treatment survives.
        const toasts = renderedToasts();
        expect(toasts).toHaveLength(1);
        expect(toasts[0]!.getAttribute("data-type")).toBe("success");
        expect(consoleSpies.warn).toHaveBeenCalledWith(expect.stringContaining('Unknown icon "not-a-real-icon"'));
        consoleSpies.warn.mockClear();

        wrapper.unmount();
    });

    it("names the toast container from the shared bag", async () => {
        state.notifications = [{ id: "n", title: "Saved" }];

        const wrapper = mountToaster();
        await settle();

        // vue-sonner keeps the container out of the tab order and appends the hotkey that reaches
        // it, so the label has to be translatable.
        const section = document.querySelector("section[aria-live='polite']");
        expect(section?.getAttribute("aria-label")).toContain("Meldungen");

        wrapper.unmount();
    });
});

describe("actions in a toast", () => {
    const viewAction = {
        type: "action",
        props: { label: "View", url: "/posts/1", variant: "link" },
    };

    it("fires v5's dispatch() as a window event with its data, as the stored panel's button does", async () => {
        state.notifications = [{ id: "ev", title: "Export ready", actions: [{ type: "action", props: { label: "Show", event: "export-ready", eventData: { id: 7 }, variant: "link" } }] }];
        const heard: unknown[] = [];
        const listener = (event: Event) => heard.push((event as CustomEvent).detail);
        window.addEventListener("export-ready", listener);

        const wrapper = mountToaster();
        await settle();

        (document.querySelector("[data-description] button") as HTMLButtonElement).click();
        await settle();

        expect(heard).toEqual([{ id: 7 }]);
        expect(state.visits).toEqual([]);

        window.removeEventListener("export-ready", listener);
        wrapper.unmount();
    });

    it("posts v5's postToUrl() to its own origin url instead of visiting it, and posts nothing to another origin", async () => {
        state.notifications = [
            { id: "p1", title: "Export failed", actions: [{ type: "action", props: { label: "Retry", url: "/exports/7/retry", postToUrl: true, variant: "link" } }] },
            { id: "p2", title: "Elsewhere", actions: [{ type: "action", props: { label: "Go", url: "https://evil.example/x", postToUrl: true, variant: "link" } }] },
        ];

        const wrapper = mountToaster();
        await settle();

        const buttons = Array.from(document.querySelectorAll("[data-description] button")) as HTMLButtonElement[];
        const button = (label: string) => buttons.find((candidate) => candidate.textContent?.trim() === label)!;

        button("Go").click();
        button("Retry").click();
        await settle();

        expect(state.visits).toEqual([{ url: "/exports/7/retry", method: "post" }]);

        wrapper.unmount();
    });

    it("renders an action as a real button and fires an Inertia visit", async () => {
        state.notifications = [{ id: "a", title: "Post saved", actions: [viewAction] }];

        const wrapper = mountToaster();
        await settle();

        const button = document.querySelector("[data-description] button");
        expect(button, "the action renders inside sonner's own description region").not.toBeNull();
        expect(button!.textContent).toContain("View");

        (button as HTMLButtonElement).click();
        await settle();

        expect(state.visits).toEqual([{ url: "/posts/1", method: undefined }]);

        wrapper.unmount();
    });

    it("dismisses the toast on dispatch so the handler's own notification stands alone", async () => {
        // Persistent on purpose: nothing but the dispatch can remove this toast,
        // so its disappearance cannot be a timer coincidence.
        state.notifications = [{ id: "b", title: "Post saved", duration: "persistent", actions: [viewAction] }];

        const wrapper = mountToaster();
        await settle();

        expect(renderedToasts(), "a persistent toast is up before the click").toHaveLength(1);

        (document.querySelector("[data-description] button") as HTMLButtonElement).click();
        await settle();
        await waitForToastCount(0);

        expect(renderedToasts(), "N3b: close immediately on dispatch").toHaveLength(0);

        wrapper.unmount();
    });

    it("keeps the body line beside the actions", async () => {
        state.notifications = [{ id: "c", title: "Post saved", body: "It is live now.", actions: [viewAction] }];

        const wrapper = mountToaster();
        await settle();

        expect(document.querySelector("[data-description]")!.textContent).toContain("It is live now.");
        expect(document.querySelector("[data-description] button")).not.toBeNull();

        wrapper.unmount();
    });

    it("renders both actions when a toast carries two", async () => {
        state.notifications = [
            {
                id: "d",
                title: "Archived",
                actions: [viewAction, { type: "action", props: { label: "Undo", action: "/undo", variant: "button" } }],
            },
        ];

        const wrapper = mountToaster();
        await settle();

        const labels = Array.from(document.querySelectorAll("[data-description] button")).map((button) => button.textContent?.trim());
        expect(labels).toEqual(["View", "Undo"]);

        wrapper.unmount();
    });

    it("confirms before dispatching, then dismisses", async () => {
        state.notifications = [
            {
                id: "e",
                title: "Archived",
                duration: "persistent",
                actions: [
                    {
                        type: "action",
                        props: {
                            label: "Undo",
                            action: "/restore",
                            variant: "link",
                            confirm: true,
                            modal: { heading: "Restore this post?", submitLabel: "Restore", cancelLabel: "Keep" },
                        },
                    },
                ],
            },
        ];

        const wrapper = mountToaster();
        await settle();

        (document.querySelector("[data-description] button") as HTMLButtonElement).click();
        await settle();

        // The confirmation is the hoisted dialog, inherited because an in-toast action is a full
        // Action node rendered by OrielAction.
        expect(document.body.textContent).toContain("Restore this post?");
        expect(state.visits, "nothing dispatches until the confirmation is answered").toEqual([]);

        const confirm = Array.from(document.querySelectorAll("button")).find((button) => button.textContent?.trim() === "Restore");
        confirm!.click();
        await settle();
        await settle();

        expect(state.visits).toEqual([{ url: "/restore", method: "post" }]);

        await waitForToastCount(0);
        expect(renderedToasts()).toHaveLength(0);

        wrapper.unmount();
    });

    it("puts the action inside the polite live region rather than the tab order", async () => {
        state.notifications = [{ id: "f", title: "Post saved", duration: "persistent", actions: [viewAction] }];

        const wrapper = mountToaster();
        await settle();

        // The ARIA reality decides: vue-sonner keeps its container at tabIndex -1, reachable by
        // hotkey, so an in-toast action is announced but not tabbed to and must never be the only
        // route to an operation.
        const section = document.querySelector("section[aria-live='polite']")!;
        const button = document.querySelector("[data-description] button")!;

        expect(section.getAttribute("tabindex")).toBe("-1");
        expect(section.contains(button)).toBe(true);
        expect(button.getAttribute("tabindex")).toBeNull();

        wrapper.unmount();
    });
});

// v5 carries two axes (`Notifications::alignment()` and `verticalAlignment()`); vue-sonner
// carries one `position` prop with six members and no vertically centred one. The mapping is
// under test, read off the two data attributes vue-sonner writes onto its list element, plus
// the authored class that places the third vertical case; reading `position` off the
// component's props would prove only that the prop was set.
describe("toaster placement (ADR-0071)", () => {
    it("defaults to v5's own defaults: right, and the top edge", async () => {
        mountToaster();
        await settle();

        const list = toasterList();
        expect(list?.getAttribute("data-x-position")).toBe("right");
        expect(list?.getAttribute("data-y-position")).toBe("top");
        expect(list?.className).not.toContain("oriel-toaster-middle");
    });

    it.each([
        ["start", "left"],
        ["left", "left"],
        ["center", "center"],
        ["end", "right"],
        ["right", "right"],
    ])("maps alignment %s onto the %s edge, keeping v5's Start/Left and End/Right aliases", async (alignment, expected) => {
        mountToaster({ alignment });
        await settle();

        expect(toasterList()?.getAttribute("data-x-position")).toBe(expected);
    });

    it.each([
        ["start", "top"],
        ["end", "bottom"],
    ])("maps verticalAlignment %s onto the %s edge", async (verticalAlignment, expected) => {
        mountToaster({ verticalAlignment });
        await settle();

        expect(toasterList()?.getAttribute("data-y-position")).toBe(expected);
    });

    it("places the centred case with the authored class, keeping the top edge for the slide-in", async () => {
        mountToaster({ verticalAlignment: "center", alignment: "start" });
        await settle();

        const list = toasterList();
        expect(list?.className).toContain("oriel-toaster-middle");
        // The edge is deliberately unchanged: only the resting place moves, so
        // the entry animation is the one the default already teaches.
        expect(list?.getAttribute("data-y-position")).toBe("top");
        expect(list?.getAttribute("data-x-position")).toBe("left");
    });

    it("still renders a real toast under a non-default placement, which is the positive control for the four assertions above", async () => {
        state.notifications = [{ id: "placed", title: "Placed", status: "info" }];
        mountToaster({ alignment: "start", verticalAlignment: "end" });
        await settle();

        expect(renderedToasts()).toHaveLength(1);
        expect(document.body.textContent).toContain("Placed");
    });
});

describe("a notification holding a BigInt", () => {
    it("still raises its toast, and the ones after it", async () => {
        state.notifications = [
            {
                id: "big-1",
                title: "Saved big",
                status: "success",
                actions: [{ type: "action", props: { label: "View", url: "/x", extraAttributes: { "data-record": 9007199254740993n } } }],
            },
            { id: "after-1", title: "Saved after", status: "success" },
        ];

        mountToaster();
        await settle();

        expect(renderedToasts()).toHaveLength(2);
    });
});
