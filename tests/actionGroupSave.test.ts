import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
    sent: [] as Array<{ method: string; url: string; data: unknown }>,
    // Holds a save in flight until the test releases it.
    gate: null as null | Promise<unknown>,
    visit: vi.fn(),
}));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        useForm: (method: string, url: string, data: Record<string, unknown>) => makeStubForm(method, url, data),
        usePage: () => ({ props: {} }),
        router: { post: vi.fn(), reload: vi.fn(), visit: hoisted.visit },
    };
});

vi.mock("@/lib/nonVisit", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/nonVisit")>();

    return {
        ...actual,
        sendJson: (method: string, url: string, data: unknown) => {
            hoisted.sent.push({ method, url, data });

            return hoisted.gate ?? Promise.resolve({ ok: true, data: {} });
        },
    };
});

vi.mock("vue-sonner", () => ({ toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { resetInlineBag } from "@/lib/inlineBag";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const mounted: Array<ReturnType<typeof mount>> = [];

function savable(children: OrielNode[]): OrielNode {
    return {
        type: "form",
        props: { action: "/settings", save: { url: "/settings/save", method: "patch" }, submitLabel: "Submit" },
        children: [{ type: "text-input", props: { name: "name", label: "Name", savesOnChange: true, savesOnBlur: true } }, ...children],
    };
}

async function settle(): Promise<void> {
    for (let i = 0; i < 4; i++) {
        await nextTick();
        await Promise.resolve();
    }
}

function render(node: OrielNode): void {
    mounted.push(mount(OrielNodeRenderer, { props: { node }, attachTo: document.body }));
}

function button(label: string): HTMLButtonElement {
    const found = [...document.body.querySelectorAll<HTMLButtonElement>("button")].filter((element) => element.textContent?.trim() === label).at(-1);

    if (found === undefined) {
        throw new Error(`No button "${label}"`);
    }

    return found;
}

async function select(group: string, item: string): Promise<void> {
    button(group).click();
    await settle();
    [...document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]')].find((element) => element.textContent?.trim() === item)!.click();
    await settle();
}

async function confirmWith(label: string): Promise<void> {
    [...document.body.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find((element) => element.textContent?.trim() === label)!.click();
    await settle();
}

/** Types into Name and leaves focus on the page body, so its blur saves the form. */
async function autosaveFromBody(): Promise<void> {
    const input = document.querySelector<HTMLInputElement>('[data-slot="input"]')!;

    input.focus();
    input.value = "Ada";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    input.blur();
    input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    await settle();
    await settle();
}

const confirmedDocs: OrielNode = {
    type: "action",
    props: { label: "Docs", url: "/docs", urlInNewTab: true, confirm: true, modal: { heading: "Leave?", submitLabel: "Open docs" } },
};

beforeEach(() => {
    hoisted.sent.length = 0;
    hoisted.gate = null;
    hoisted.visit.mockReset();
    resetInlineBag();
});

afterEach(() => {
    for (const wrapper of mounted.splice(0)) {
        wrapper.unmount();
    }

    document.body.innerHTML = "";
});

describe("a group whose item saves its form", () => {
    it("shows the save on its trigger while it is in flight, and stays usable", async () => {
        let release!: (value: unknown) => void;
        hoisted.gate = new Promise((resolve) => (release = resolve));
        render(savable([{ type: "action-group", props: { label: "More" }, children: [{ type: "action", props: { label: "Group save", savesForm: true } }] }]));

        await select("More", "Group save");

        expect(hoisted.sent).toHaveLength(1);
        expect(button("More").getAttribute("aria-busy")).toBe("true");
        expect(button("More").querySelector(".animate-spin")).not.toBeNull();
        // A save never disables the trigger, so it never takes focus from it.
        expect(button("More").disabled).toBe(false);

        release({ ok: true, data: {} });
        await settle();

        expect(button("More").getAttribute("aria-busy")).toBeNull();
        expect(button("More").querySelector(".animate-spin")).toBeNull();
    });

    it("shows the save on an icon-only trigger too", async () => {
        let release!: (value: unknown) => void;
        hoisted.gate = new Promise((resolve) => (release = resolve));
        render(savable([{ type: "action-group", children: [{ type: "action", props: { label: "Group save", savesForm: true } }] }]));
        const trigger = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('button[aria-label="Open menu"]')!;

        trigger().click();
        await settle();
        [...document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]')].find((element) => element.textContent?.trim() === "Group save")!.click();
        await settle();

        expect(hoisted.sent).toHaveLength(1);
        expect(trigger().getAttribute("aria-busy")).toBe("true");
        expect(trigger().querySelector(".animate-spin")).not.toBeNull();

        release({ ok: true, data: {} });
        await settle();

        expect(trigger().getAttribute("aria-busy")).toBeNull();
        expect(trigger().querySelector(".animate-spin")).toBeNull();
    });

    it("leaves focus where the reader put it when a later autosave lands after a confirmed item that started nothing", async () => {
        const open = vi.spyOn(window, "open").mockImplementation(() => null);
        render(savable([{ type: "action-group", props: { label: "More" }, children: [confirmedDocs] }]));

        await select("More", "Docs");
        await confirmWith("Open docs");
        expect(open).toHaveBeenCalledTimes(1);

        await autosaveFromBody();

        expect(hoisted.sent).toHaveLength(1);
        expect(document.activeElement).toBe(document.body);
        open.mockRestore();
    });

    it("still returns focus to its trigger once a confirmed item's own visit frees it", async () => {
        let finish!: () => void;
        hoisted.visit.mockImplementation((_url: string, options: { onStart?: () => void; onFinish?: () => void }) => {
            options.onStart?.();
            finish = () => options.onFinish?.();
        });
        render({ type: "action-group", props: { label: "More" }, children: [{ type: "action", props: { label: "Archive", action: "/archive", confirm: true, modal: { heading: "Archive?", submitLabel: "Yes" } } }] });

        await select("More", "Archive");
        await confirmWith("Yes");
        expect(hoisted.visit).toHaveBeenCalledTimes(1);
        (document.activeElement as HTMLElement | null)?.blur();
        expect(document.activeElement).toBe(document.body);

        finish();
        await settle();

        expect(document.activeElement).toBe(button("More"));
    });
});
