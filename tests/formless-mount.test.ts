import { router } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

// ADR-0114 amendment: a nested action whose modal has no form (a confirmation, or content only)
// posts the same mount pass on click and opens only on its answer. The harness is
// mount-pass.test.ts's: Inertia's real useForm, visits answered by spies on core's router.
const shared = vi.hoisted(() => ({ page: undefined as unknown as { props: { oriel: { effects: Array<Record<string, unknown>> } } } }));

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@inertiajs/vue3")>();
    const { reactive } = await import("vue");

    shared.page = reactive({ props: { oriel: { effects: [] } } });

    return { ...actual, usePage: () => shared.page };
});

const nonVisit = vi.hoisted(() => ({ getJson: vi.fn(() => new Promise(() => {})) }));

vi.mock("@/lib/nonVisit", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/nonVisit")>()), getJson: nonVisit.getJson }));

import type { OrielNode } from "@/index";
import { OrielModalHost, useOrielModals } from "@/index";
import { resetEffectBookkeeping } from "@/lib/effects";
import { REACTIVE_KEY } from "@/protocol";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

type Spy = MockInstance<(url: unknown, data?: unknown, options?: Record<string, unknown>) => void>;

interface VisitOptions {
    onStart: () => void;
    onBeforeUpdate: (page: { props: Record<string, unknown> }) => void;
    onFinish: () => void;
}

const spies = {} as { post: Spy; visit: Spy };
const mounted: Array<ReturnType<typeof mount>> = [];

beforeEach(() => {
    resetEffectBookkeeping();
    spies.post = vi.spyOn(router, "post").mockImplementation(() => {}) as unknown as Spy;
    spies.visit = vi.spyOn(router, "visit").mockImplementation(() => {}) as unknown as Spy;
});

afterEach(() => {
    vi.restoreAllMocks();

    for (const wrapper of mounted.splice(0)) {
        wrapper.unmount();
    }

    useOrielModals().stack.value.splice(0);
    shared.page.props.oriel.effects = [];
    document.body.innerHTML = "";
});

function textInput(name: string): OrielNode {
    return { type: "text-input", props: { name, label: name } };
}

function plan(footer: OrielNode[]): OrielNode {
    return {
        type: "action",
        key: "plan",
        props: { label: "Plan a task", action: "/plans" },
        children: [textInput("title")],
        slots: { "modal-footer-actions": footer },
    };
}

const MOUNTING = { reactive: "/plans/_oriel/reactive", readsParent: true, opensAfterMount: true };

function archive(extra: Record<string, unknown> = MOUNTING): OrielNode {
    return {
        type: "action",
        key: "archive",
        props: { label: "Archive plan", action: "/plans/archive", confirm: true, modal: { heading: "Archive this plan?", submitLabel: "Archive", cancelLabel: "Keep it" }, ...extra },
    };
}

function preview(): OrielNode {
    return {
        type: "action",
        key: "preview",
        props: { label: "Preview plan", ...MOUNTING },
        slots: { "modal-content": [{ type: "text", props: { content: "What the plan will look like." } }] },
    };
}

async function settle(): Promise<void> {
    await nextTick();
    await flushPromises();
    await nextTick();
}

async function host(...open: OrielNode[]): Promise<void> {
    mounted.push(mount(OrielModalHost, { attachTo: document.body }));

    for (const node of open) {
        useOrielModals().open(node);
    }

    await settle();
}

function button(label: string): HTMLButtonElement {
    return [...document.body.querySelectorAll<HTMLButtonElement>("button")].filter((element) => element.textContent?.trim() === label).at(-1)!;
}

function input(name: string): HTMLInputElement {
    const label = [...document.body.querySelectorAll("label")].filter((element) => element.textContent?.trim() === name).at(-1);

    return (label === undefined ? null : document.getElementById(label.htmlFor)) as HTMLInputElement;
}

function confirmation(): HTMLElement | null {
    return document.body.querySelector('[role="alertdialog"]');
}

function mountPasses(): Array<Record<string, unknown>> {
    return spies.post.mock.calls.map((call) => (call[1] as Record<string, Record<string, unknown>>)[REACTIVE_KEY]!).filter((body) => body?.mounting === true);
}

function lastPostOptions(): VisitOptions {
    return spies.post.mock.calls.at(-1)![2] as unknown as VisitOptions;
}

async function answer(options: VisitOptions, scope: unknown): Promise<void> {
    options.onStart();
    await settle();
    options.onBeforeUpdate({ props: { actionScope: scope } });
    options.onFinish();
    await settle();
}

function press(key: string, modifiers: KeyboardEventInit = {}): void {
    document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...modifiers }));
}

describe("a confirmation that mounts first", () => {
    it("posts the mount pass on click with nothing seeded, and opens no confirmation yet", async () => {
        await host(plan([archive()]));
        spies.post.mockClear();

        button("Archive plan").click();
        await settle();

        expect(mountPasses()).toEqual([expect.objectContaining({ action: "archive", state: {}, opening: [], mounting: true, parents: [{ key: "plan", state: { title: "" } }] })]);
        expect(confirmation()).toBeNull();
    });

    it("keeps the trigger busy until the answer lands", async () => {
        await host(plan([archive()]));
        button("Archive plan").click();
        await settle();

        const options = lastPostOptions();

        options.onStart();
        await settle();
        expect(button("Archive plan").disabled).toBe(true);

        options.onBeforeUpdate({ props: { actionScope: archive() } });
        options.onFinish();
        await settle();
        expect(button("Archive plan").disabled).toBe(false);
    });

    it("opens the confirmation on a clean answer, and confirming fires the action", async () => {
        await host(plan([archive()]));
        button("Archive plan").click();
        await settle();

        await answer(lastPostOptions(), archive());

        expect(confirmation()?.textContent).toContain("Archive this plan?");

        spies.visit.mockClear();
        button("Archive").click();
        await settle();

        expect(spies.visit).toHaveBeenCalledWith("/plans/archive", expect.objectContaining({ method: "post" }));
    });

    it("declines to open on errors, painting each on its parent's own field", async () => {
        await host(plan([archive()]));
        button("Archive plan").click();
        await settle();

        await answer(lastPostOptions(), { type: "action", key: "archive", props: { mountErrors: { "_oriel_parents.0.title": "The title field is required." } } });

        expect(confirmation()).toBeNull();
        expect(document.body.textContent).toContain("The title field is required.");
        expect(input("title").getAttribute("aria-invalid")).toBe("true");
    });

    it("opens nothing once its parent has closed while the mount pass was in flight", async () => {
        await host(plan([archive()]));
        button("Archive plan").click();
        await settle();

        const options = lastPostOptions();

        options.onStart();
        useOrielModals().close(useOrielModals().stack.value[0]!.id);
        await settle();
        options.onBeforeUpdate({ props: { actionScope: archive() } });
        options.onFinish();
        await settle();

        expect(confirmation()).toBeNull();
    });

    it("sends the mount pass from its key binding too, opening nothing before the answer", async () => {
        await host(plan([archive({ ...MOUNTING, keyBindings: ["mod+k"] })]));
        spies.post.mockClear();

        press("k", { ctrlKey: true });
        await settle();

        expect(mountPasses()).toHaveLength(1);
        expect(confirmation()).toBeNull();
    });

    it("opens at once without the flag, the positive control", async () => {
        await host(plan([archive({})]));
        spies.post.mockClear();

        button("Archive plan").click();
        await settle();

        expect(mountPasses()).toEqual([]);
        expect(confirmation()?.textContent).toContain("Archive this plan?");
    });
});

describe("a content modal that mounts first", () => {
    it("posts the mount pass on click and opens on its answer", async () => {
        await host(plan([preview()]));
        spies.post.mockClear();

        button("Preview plan").click();
        await settle();

        expect(mountPasses()).toEqual([expect.objectContaining({ action: "preview", state: {}, opening: [], mounting: true })]);
        expect(useOrielModals().stack.value).toHaveLength(1);

        await answer(lastPostOptions(), preview());

        expect(useOrielModals().stack.value).toHaveLength(2);
        expect(document.body.textContent).toContain("What the plan will look like.");
    });
});

// ADR-0114 amendment, the row's record: a formless action in a row modal whose mount reads the
// record carries the row's key, only so its mount pass can name the row.
describe("a formless action that names its row", () => {
    it("sends a confirmation's mount pass naming its row", async () => {
        await host(plan([archive({ ...MOUNTING, record: "7" })]));
        spies.post.mockClear();

        button("Archive plan").click();
        await settle();

        expect(mountPasses()).toEqual([expect.objectContaining({ action: "archive", record: "7", mounting: true })]);

        await answer(lastPostOptions(), archive({ ...MOUNTING, record: "{key}" }));

        expect(confirmation()?.textContent).toContain("Archive this plan?");
    });
});

// ADR-0116: a content modal naming its row carries `formless`, since a record and no fields is also
// a withheld form's shape. Two guesses from what the client holds were reverted (ADR-0114 amendment,
// R2-1), one by the content the node carries and one by the fields its answer carries; each broke the
// other shape. These pins are that negative spec: every one of the four readings below holds.
describe("a content modal naming its row", () => {
    function peek(extra: Record<string, unknown> = {}): OrielNode {
        return {
            type: "action",
            key: "peek",
            props: { label: "Peek", reactive: "/rows/_oriel/reactive", opensAfterMount: true, record: "7", formless: true, ...extra },
            slots: { "modal-content": [{ type: "text", props: { content: "Peek at [{key}]" } }] },
        };
    }

    function dialog(): Element {
        return [...document.body.querySelectorAll('[role="dialog"]')].at(-1)!;
    }

    it("posts a mount pass naming its row, and opens as content with no submit", async () => {
        await host(plan([peek()]));
        spies.post.mockClear();

        button("Peek").click();
        await settle();

        expect(mountPasses()).toEqual([expect.objectContaining({ action: "peek", record: "7", mounting: true })]);

        await answer(lastPostOptions(), { ...peek({ record: undefined, formless: undefined }), slots: { "modal-content": [{ type: "text", props: { content: "Peek at [Apollo]" } }] } });

        expect(dialog().textContent).toContain("Peek at [Apollo]");
        expect(dialog().querySelector("form")).toBeNull();
        expect(dialog().querySelector('button[type="submit"]')).toBeNull();
    });

    it("opens as content with no submit when all its content is hidden for its row", async () => {
        await host(plan([peek()]));
        button("Peek").click();
        await settle();

        await answer(lastPostOptions(), { type: "action", key: "peek", props: { label: "Peek" } });

        expect(useOrielModals().stack.value).toHaveLength(2);
        expect(dialog().querySelector('button[type="submit"]')).toBeNull();
    });
});

describe("a withheld row form whose fields are all hidden for its row", () => {
    it("still opens as a form with its submit", async () => {
        const approve: OrielNode = { type: "action", key: "approve", props: { label: "Approve", action: "/rows/7/approve", reactive: "/rows/_oriel/reactive", record: "7" } };

        await host(approve);
        const options = lastPostOptions();

        await answer(options, { ...approve, props: { ...approve.props, record: "{key}" } });

        const dialog = [...document.body.querySelectorAll('[role="dialog"]')].at(-1)!;

        expect(dialog.querySelector('button[type="submit"]')).not.toBeNull();
    });
});

// Review round two, R2-5, pre-existing: a confirmed action's trigger is disabled while its visit is in
// flight, so focus returned to it as the dialog closed fell to the page body and stayed there.
describe("focus after a confirmed confirmation", () => {
    function inFlight(): { finish: () => void } {
        let finish = (): void => {};

        spies.visit.mockImplementation(((_url: unknown, _data?: unknown, options?: Record<string, unknown>) => {
            const visit = (options ?? _data) as { onStart?: () => void; onFinish?: () => void };

            visit.onStart?.();
            finish = () => visit.onFinish?.();
        }) as never);

        return { finish: () => finish() };
    }

    it("returns to the button once its visit lands", async () => {
        await host(plan([archive({})]));
        const visit = inFlight();

        button("Archive plan").click();
        await settle();
        button("Archive").click();
        await settle();

        expect(confirmation()).toBeNull();

        visit.finish();
        await settle();

        expect(document.activeElement).toBe(button("Archive plan"));
    });

    it("returns to a group's trigger once the item's visit lands", async () => {
        function group(items: OrielNode[]): OrielNode {
            return { type: "action-group", props: { translations: { openMenu: "Open menu" } }, children: items };
        }

        await host(plan([group([archive({})])]));
        const visit = inFlight();

        document.body.querySelector<HTMLButtonElement>('button[aria-label="Open menu"]')!.click();
        await settle();
        [...document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]')].find((item) => item.textContent?.trim() === "Archive plan")!.click();
        await settle();
        button("Archive").click();
        await settle();

        visit.finish();
        await settle();

        expect(document.activeElement).toBe(document.body.querySelector('button[aria-label="Open menu"]'));
    });

    it("leaves focus where the reader moved it while the visit was in flight", async () => {
        await host(plan([archive({})]));
        const visit = inFlight();

        button("Archive plan").click();
        await settle();
        button("Archive").click();
        await settle();

        input("title").focus();
        visit.finish();
        await settle();

        expect(document.activeElement).toBe(input("title"));
    });
});

// Found in passing, pre-existing since ADR-0015: the key binding called the click handler, which
// had no confirmation branch, so the shortcut fired the action with no confirmation at all.
describe("a confirming action's key binding", () => {
    it("opens the confirmation rather than firing the action", async () => {
        await host(plan([archive({ keyBindings: ["mod+k"] })]));
        spies.visit.mockClear();

        press("k", { ctrlKey: true });
        await settle();

        expect(spies.visit).not.toHaveBeenCalled();
        expect(confirmation()?.textContent).toContain("Archive this plan?");
    });
});

describe("an action group's item", () => {
    function group(items: OrielNode[]): OrielNode {
        return { type: "action-group", props: { translations: { openMenu: "Open menu" } }, children: items };
    }

    async function select(label: string): Promise<void> {
        document.body.querySelector<HTMLButtonElement>('button[aria-label="Open menu"]')!.click();
        await settle();

        [...document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]')].find((item) => item.textContent?.trim() === label)!.click();
        await settle();
    }

    // Review round one, F8, pre-existing since ADR-0015: the dialog is hoisted out of the menu with
    // no trigger of its own, so closing it left focus on the page body.
    it("returns focus to the group's trigger once its confirmation closes", async () => {
        await host(plan([group([archive({})])]));

        await select("Archive plan");
        expect(confirmation()).not.toBeNull();

        button("Keep it").click();
        await settle();

        expect(confirmation()).toBeNull();
        expect(document.activeElement).toBe(document.body.querySelector('button[aria-label="Open menu"]'));
    });

    it("sends a confirmation's mount pass, and opens it only on a clean answer", async () => {
        await host(plan([group([archive()])]));
        spies.post.mockClear();

        await select("Archive plan");

        expect(mountPasses()).toHaveLength(1);
        expect(confirmation()).toBeNull();

        await answer(lastPostOptions(), { type: "action", key: "archive", props: { mountErrors: { "_oriel_parents.0.title": "The title field is required." } } });
        expect(confirmation()).toBeNull();

        await select("Archive plan");
        await answer(lastPostOptions(), archive());
        expect(confirmation()?.textContent).toContain("Archive this plan?");
    });

    // Found in passing, pre-existing since ADR-0106: a grouped row action whose modal reads its
    // record is withheld until its row is named, so it has no fields, and the item fired its
    // action as a visit instead of opening the modal.
    it("opens a withheld row modal rather than firing its action", async () => {
        const withheld: OrielNode = { type: "action", key: "rename", props: { label: "Rename", action: "/projects/7/rename", reactive: "/projects/_oriel/reactive", record: "7" } };

        await host(plan([group([withheld])]));
        spies.visit.mockClear();

        await select("Rename");

        expect(spies.visit).not.toHaveBeenCalled();
        expect(useOrielModals().stack.value.at(-1)!.node.key).toBe("rename");
    });

    // Found in passing, pre-existing: an item whose modal has content and no form fired its
    // action as a visit, where a button opens the modal.
    it("opens a content modal rather than firing its action", async () => {
        const info: OrielNode = { type: "action", key: "info", props: { label: "About this plan" }, slots: { "modal-content": [{ type: "text", props: { content: "Plans roll up into projects." } }] } };

        await host(plan([group([info])]));
        spies.visit.mockClear();

        await select("About this plan");

        expect(spies.visit).not.toHaveBeenCalled();
        expect(useOrielModals().stack.value.at(-1)!.node.key).toBe("info");
    });
});
