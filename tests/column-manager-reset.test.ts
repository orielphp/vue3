import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import OrielColumnManager from "@/components/table/OrielColumnManager.vue";
import type { TableTr } from "@/lib/tableTranslations";

// Where the column manager's reset paints: Header is the default on both resets, Footer moves it
// beneath the toggles after Apply, and the modal always puts it in its footer after Apply, as v5's
// does. The surfaces portal to the body, so they are mounted attached and read from the document
// in DOM order.
const tr: TableTr = (_key, fallback) => fallback;
const attached: { unmount: () => void }[] = [];

afterEach(() => {
    attached.splice(0).forEach((wrapper) => wrapper.unmount());
});

async function open(chrome: Record<string, unknown> | undefined): Promise<string[]> {
    const wrapper = mount(OrielColumnManager, {
        attachTo: document.body,
        props: {
            columns: [{ key: "budget", label: "Budget" }, { key: "score", label: "Score" }],
            isHidden: () => false,
            toggle: () => {},
            reset: () => {},
            tr,
            chrome,
        },
    });

    attached.push(wrapper);

    const trigger = wrapper.find('[data-slot="table-column-manager-trigger"]');
    await trigger.trigger("pointerdown", { button: 0 });
    await trigger.trigger("click");
    await vi.waitFor(() => expect(document.querySelector('[data-slot="table-column-manager-apply"]')).not.toBeNull());

    const surface = document.querySelector('[data-slot="table-column-manager"]');

    return [...(surface?.querySelectorAll("[data-slot]") ?? [])]
        .map((node) => node.getAttribute("data-slot") ?? "")
        .filter((slot) => ["table-column-manager-reset", "table-column-toggle", "table-column-manager-apply"].includes(slot));
}

describe("the column manager's reset position (ADR-0097)", () => {
    it("puts the dropdown's reset above the toggles by default", async () => {
        expect(await open(undefined)).toEqual([
            "table-column-manager-reset",
            "table-column-toggle",
            "table-column-toggle",
            "table-column-manager-apply",
        ]);
    });

    it("puts it after Apply, beneath the toggles, under resetPosition footer", async () => {
        expect(await open({ resetPosition: "footer" })).toEqual([
            "table-column-toggle",
            "table-column-toggle",
            "table-column-manager-apply",
            "table-column-manager-reset",
        ]);
    });

    it("puts the modal's reset in its footer after Apply, with no position on the wire", async () => {
        expect(await open({ layout: "modal" })).toEqual([
            "table-column-toggle",
            "table-column-toggle",
            "table-column-manager-apply",
            "table-column-manager-reset",
        ]);
    });

    it("scrolls a modal taller than the viewport, so a long column list still reaches Apply", async () => {
        await open({ layout: "modal" });

        expect([...document.querySelector('[data-slot="table-column-manager"]')!.classList]).toEqual(expect.arrayContaining(["max-h-[calc(100dvh-var(--spacing)*8)]", "overflow-y-auto"]));
    });
});
