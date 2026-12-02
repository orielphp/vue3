import { router } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from "vitest";

// An action refused under authorizationNotification() (ADR-0170 amendment, round 23) arrives with
// no modal and `opensAfterMount`: the click asks the server through a mount pass, opens nothing on
// its null answer, and the refusal arrives as the page's own toast. The harness is
// formless-mount.test.ts's: Inertia's real useForm, visits answered by spies on core's router.
const shared = vi.hoisted(() => ({ page: undefined as unknown as { props: { oriel: { effects: unknown[]; notifications: unknown[] } } } }));

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@inertiajs/vue3")>();
    const { reactive } = await import("vue");

    shared.page = reactive({ props: { oriel: { effects: [], notifications: [] } } });

    return { ...actual, usePage: () => shared.page };
});

import type { OrielNode } from "@/index";
import { OrielModalHost, OrielNodeRenderer, OrielToaster, useOrielModals } from "@/index";
import { resetEffectBookkeeping } from "@/lib/effects";
import { REACTIVE_KEY } from "@/protocol";
import { installConsoleGuard } from "./console-guard";
import { describeWithFixtures, loadFixture } from "./fixtures";

installConsoleGuard();

type Spy = MockInstance<(url: unknown, data?: unknown, options?: Record<string, unknown>) => void>;

interface VisitOptions {
    onStart: () => void;
    onBeforeUpdate: (page: { props: Record<string, unknown> }) => void;
    onFinish: () => void;
}

const spies = {} as { post: Spy; visit: Spy };
const mounted: Array<ReturnType<typeof mount>> = [];
let toastId = 0;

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
    shared.page.props.oriel.notifications = [];
    document.body.innerHTML = "";
});

async function settle(): Promise<void> {
    for (let i = 0; i < 3; i += 1) {
        await nextTick();
        await flushPromises();
    }
}

async function draw(node: OrielNode): Promise<void> {
    mounted.push(mount(OrielModalHost, { attachTo: document.body }));
    mounted.push(mount(OrielToaster, { attachTo: document.body }));
    mounted.push(mount(OrielNodeRenderer, { props: { node }, attachTo: document.body }));
    await settle();
}

function button(label: string): HTMLElement {
    return [...document.body.querySelectorAll<HTMLElement>("button, [role=menuitem]")].filter((element) => element.textContent?.trim() === label).at(-1)!;
}

function mountPasses(): Array<{ url: unknown; body: Record<string, unknown> }> {
    return spies.post.mock.calls.map((call) => ({ url: call[0], body: (call[1] as Record<string, Record<string, unknown>>)[REACTIVE_KEY]! })).filter((call) => call.body?.mounting === true);
}

/** Answers the one mount pass as core does for a refused reader: no scope, the refusal as a toast. */
async function refuse(title: string): Promise<void> {
    const options = spies.post.mock.calls.at(-1)![2] as unknown as VisitOptions;

    options.onStart();
    await settle();
    shared.page.props.oriel.notifications = [{ id: `refused-${(toastId += 1)}`, title, status: "danger" }];
    options.onBeforeUpdate({ props: { actionScope: null } });
    options.onFinish();
    await settle();
}

function expectNothingOpened(): void {
    expect(useOrielModals().stack.value).toEqual([]);
    expect(document.body.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull();
    expect(spies.visit).not.toHaveBeenCalled();
}

async function expectToast(title: string): Promise<void> {
    await vi.waitFor(() => expect(document.body.querySelector("[data-sonner-toast]")?.textContent).toContain(title));
}

describeWithFixtures("an action refused at mount", () => {
    it.each(["nodes/action-modal-refused-at-mount.json", "nodes/action-confirm-refused-at-mount.json"])("asks the server on click and opens nothing for the header action %s", async (fixture) => {
        const node = loadFixture<OrielNode>(fixture);

        await draw(node);
        button(String(node.props?.label)).click();
        await settle();

        expect(mountPasses()).toEqual([{ url: "/plans/_oriel/reactive", body: expect.objectContaining({ action: node.key, mounting: true }) }]);
        expect(spies.post).toHaveBeenCalledTimes(1);

        await refuse("Admins only");

        expectNothingOpened();
        await expectToast("Admins only");
    });

    it("asks the server on click and opens nothing for a member of an action group", async () => {
        const member = loadFixture<OrielNode>("nodes/action-modal-refused-at-mount.json");

        await draw({ type: "action-group", props: { label: "More" }, children: [member] });
        button("More").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
        button("More").click();
        await settle();
        button("Rename plan").click();
        await settle();

        expect(mountPasses()).toEqual([{ url: "/plans/_oriel/reactive", body: expect.objectContaining({ action: "rename-plan", mounting: true }) }]);
        expect(spies.post).toHaveBeenCalledTimes(1);

        await refuse("Admins only");

        expectNothingOpened();
        await expectToast("Admins only");
    });
});

it("asks the server for the refused row on click and opens nothing, while an allowed row opens at once", async () => {
    const audit: OrielNode = {
        type: "action",
        key: "audit",
        props: { label: "Audit", action: "/orders/{key}/audit", reactive: "/orders/_oriel/reactive" },
        children: [{ type: "text-input", props: { name: "note", label: "Note" } }],
    };

    await draw({
        type: "table",
        props: {
            id: "orders",
            columns: [{ key: "number", label: "Number" }],
            recordActions: [audit],
            rows: [
                { _key: "1", number: "OR-1" },
                { _key: "2", number: "OR-2", _actionProps: { audit: { record: "{key}", opensAfterMount: true } } },
            ],
        },
    });

    const [allowed, refused] = [...document.body.querySelectorAll('[data-slot="table-row-actions"]')].map((cell) => cell.querySelector("button")!);

    refused!.click();
    await settle();

    expect(mountPasses()).toEqual([{ url: "/orders/_oriel/reactive", body: expect.objectContaining({ action: "audit", record: "2", mounting: true }) }]);

    await refuse("Shipped");

    expectNothingOpened();
    await expectToast("Shipped");

    // The positive control: the allowed row opens its modal with no mount pass.
    allowed!.click();
    await settle();

    expect(mountPasses()).toHaveLength(1);
    expect(useOrielModals().stack.value).toHaveLength(1);
});
