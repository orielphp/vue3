import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, reactive } from "vue";

const hoisted = vi.hoisted(() => ({ page: { props: {} } as { props: Record<string, unknown> } }));

vi.mock("@inertiajs/vue3", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@inertiajs/vue3")>()),
    usePage: () => hoisted.page,
}));

import OrielGlobalSearch from "@/components/OrielGlobalSearch.vue";
import OrielToaster from "@/components/OrielToaster.vue";
import OrielSimplePage from "@/components/OrielSimplePage.vue";
import OrielShellNotifications from "@/components/shell/OrielShellNotifications.vue";
import { OrielNodeRenderer } from "@/index";
import type { OrielNode } from "@/index";
import { resetNotificationBookkeeping } from "@/lib/notifications";
import { consoleSpies } from "./console-guard";

/**
 * A name from the wire that is an inherited member of Object, or one nobody declared, reaches a
 * lookup table with no entry for it: the reader gets the table's fallback (ADR-0002), never a throw
 * and never Object's function drawn as text. ownNamesComponents.test.ts holds the class tables
 * whose two answers are comparable markup; these are the sites that need a page, a toast or a click.
 */
const INHERITED = ["constructor", "toString", "hasOwnProperty", "__proto__", "valueOf"];
const UNKNOWN = "zzz-unknown";

beforeEach(() => {
    hoisted.page = reactive({ props: {} }) as typeof hoisted.page;
});

describe.each([...INHERITED, UNKNOWN])("the name %s as a notification status", (status) => {
    async function settle(): Promise<void> {
        await nextTick();
        await flushPromises();
        await nextTick();
        await flushPromises();
    }

    beforeEach(() => resetNotificationBookkeeping());
    afterEach(() => document.body.replaceChildren());

    it("toasts as a plain notification, with its text and the default kind, and does not throw", async () => {
        hoisted.page.props = { oriel: { notifications: [{ id: "1", title: "Saved", body: "Done", status, iconColor: "primary" }] } };

        const wrapper = mount(OrielToaster, { attachTo: document.body });
        await settle();

        const toasts = document.querySelectorAll("[data-sonner-toast]");
        expect(toasts).toHaveLength(1);
        expect(toasts[0]!.textContent).toContain("Saved");
        expect(toasts[0]!.textContent).not.toContain("native code");
        expect(toasts[0]!.getAttribute("data-type")).toBe("default");
        wrapper.unmount();
    });

    it("draws a stored notification's icon with no status colour", async () => {
        hoisted.page.props = { orielDatabaseNotifications: { unread: 1, urls: {}, notifications: [{ id: "n", title: "Backup", date: "now", status, icon: "info" }] } };
        const wrapper = mount(OrielShellNotifications, { props: { labels: { notifications: "Notifications", markAllAsRead: "Mark all as read", clear: "Clear", closeNotification: "Close", empty: "None", emptyDescription: "" } }, attachTo: document.body });
        await wrapper.get('[data-slot="shell-notifications-trigger"]').trigger("click");
        await flushPromises();

        const icon = document.querySelector('[data-slot="shell-notification"] svg');
        expect(document.querySelector('[data-slot="shell-notification"]')!.textContent).toContain("Backup");
        expect(icon, "the icon is drawn").not.toBeNull();
        expect(icon!.getAttribute("class") ?? "").not.toMatch(/text-(success|warning|destructive|info)/);
        wrapper.unmount();
    });
});

it("draws a stored notification's icon in its status colour (positive control)", async () => {
    hoisted.page.props = { orielDatabaseNotifications: { unread: 1, urls: {}, notifications: [{ id: "n", title: "Backup", date: "now", status: "success", icon: "info" }] } };
    const wrapper = mount(OrielShellNotifications, { props: { labels: { notifications: "Notifications", markAllAsRead: "Mark all as read", clear: "Clear", closeNotification: "Close", empty: "None", emptyDescription: "" } }, attachTo: document.body });
    await wrapper.get('[data-slot="shell-notifications-trigger"]').trigger("click");
    await flushPromises();

    expect(document.querySelector('[data-slot="shell-notification"] svg')!.getAttribute("class")).toContain("text-success");
    wrapper.unmount();
});

describe.each(INHERITED)("the inherited name %s as a page form's actions alignment", (name) => {
    it("draws the actions row as an unknown alignment does", () => {
        const form: OrielNode = { type: "form", props: { action: "/login", submitLabel: "Sign in" }, children: [{ type: "text-input", props: { name: "email" } }] };
        const drawn = (alignment: string) => mount(OrielSimplePage, { props: { envelope: { protocol: 1, schema: form }, formActionsAlignment: alignment } }).get('[data-slot="form-actions"]').attributes("class");

        expect(drawn(name)).toBe(drawn(UNKNOWN));
    });
});

describe.each(INHERITED)("the inherited name %s as a simple page's max width", (name) => {
    it("is put on the card as the class string, as an unknown width is", () => {
        const card = (maxWidth: string) => mount(OrielSimplePage, { props: { envelope: { protocol: 1, schema: { type: "text", props: { content: "Hi" } } }, maxWidth } }).get('[data-slot="simple-main"]').classes();

        expect(card(name)).toContain(name);
        expect(card(name)).not.toContain("max-w-lg");
    });
});

describe.each(INHERITED)("the inherited name %s as a rich editor toolbar button", (name) => {
    const editor = (): OrielNode => ({ type: "rich-editor", props: { name: "body", label: "Body", toolbarButtons: [[name, "bold"]] } });

    it("draws a button labelled by its name, no icon, and a click does nothing", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: editor() }, attachTo: document.body });
        await vi.waitFor(() => expect(document.body.querySelector(".ProseMirror")).not.toBeNull());
        await flushPromises();

        const button = wrapper.get('[role="toolbar"] button');
        expect(button.attributes("title"), "the unknown button comes first").not.toBe("Bold");
        expect(button.attributes("aria-label")).toBe(name);
        expect(button.attributes("title")).toBe(name);
        expect(button.attributes("aria-pressed")).toBeUndefined();
        expect(button.attributes("aria-expanded")).toBeUndefined();
        expect(button.attributes("aria-disabled")).toBeUndefined();
        expect(button.find("svg").exists()).toBe(false);

        await button.trigger("click");
        await flushPromises();

        expect(consoleSpies.error).not.toHaveBeenCalled();
        wrapper.unmount();
    });
});

describe.each(INHERITED)("the inherited name %s as a markdown editor toolbar button", (name) => {
    it("draws a button labelled by its name, no icon, and a click does nothing", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: { type: "markdown-editor", props: { name: "body", label: "Body", toolbarButtons: [[name, "bold"]] } } }, attachTo: document.body });
        await vi.waitFor(() => expect(document.body.querySelector(".CodeMirror")).not.toBeNull());
        await flushPromises();

        const button = wrapper.get('[role="toolbar"] button');
        expect(button.attributes("aria-label")).toBe(name);
        expect(button.find("svg").exists()).toBe(false);

        await button.trigger("click");
        await flushPromises();

        expect(consoleSpies.error).not.toHaveBeenCalled();
        wrapper.unmount();
    });
});

describe.each(INHERITED)("the inherited name %s in a global search key binding", (name) => {
    it.each([true, false])("draws the key's own letters as an unknown key is, whether the platform is Mac (%s) or not", (mac) => {
        vi.spyOn(navigator, "platform", "get").mockReturnValue(mac ? "MacIntel" : "Linux x86_64");
        const suffix = (binding: string) => mount(OrielGlobalSearch, { props: { url: "/search", keyBindings: [binding], keyBindingSuffix: true } }).get('[data-slot="global-search-suffix"]').text();

        expect(suffix(`mod+${name}`)).toBe(suffix("mod+zzz-unknown").replace("ZZZ-UNKNOWN", name.toUpperCase()));
        expect(suffix(name)).not.toContain("native code");
    });
});
