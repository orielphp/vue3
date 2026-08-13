import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ forms: [] as unknown[] }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
        usePage: () => ({ props: {} }),
    };
});

import { OrielNodeRenderer } from "@/index";
import { rowFromNodes } from "@/lib/itemFields";
import type { OrielNode } from "@/protocol";
import { installConsoleGuard } from "./console-guard";
import type { StubForm } from "./oriel-form-stub";

installConsoleGuard();

/**
 * ADR-0063 V3: no resolved default is ever the wire node's own object.
 *
 * The landmine as filed: rowFromNodes wrote `node.props.default` BY REFERENCE
 * into every row built from that node, so every row added from one template
 * shared one map — with each other and with the wire node itself. Not live only
 * because no shipped field mutates its model in place, which is the same
 * unwritten-invariant-plus-landmine shape the ADR-0062 Builder clone defect
 * grew from. The mutant for these pins is literally the shared reference:
 * remove the clone at the hand-off and every assertion below goes red.
 */

const TEMPLATE: OrielNode = {
    type: "repeater-item",
    children: [
        { type: "text-input", props: { name: "items.*.title", label: "Title" } },
        { type: "key-value", props: { name: "items.*.meta", label: "Meta", default: { tone: "warm" } } },
    ],
};

function currentForm(): StubForm {
    return hoisted.forms[hoisted.forms.length - 1] as StubForm;
}

beforeEach(() => {
    hoisted.forms.length = 0;
});

describe("a resolved default is never the wire node's own object (ADR-0063 V3)", () => {
    it("gives two rows from one template their own copies of an authored default map", () => {
        const rowA = rowFromNodes(TEMPLATE.children ?? [], "items", () => "");
        const rowB = rowFromNodes(TEMPLATE.children ?? [], "items", () => "");

        // The in-place write no shipped field performs today, done deliberately.
        (rowA.meta as Record<string, string>).tone = "cold";
        (rowA.meta as Record<string, string>).added = "later";

        // The sibling row is untouched...
        expect(rowB.meta).toEqual({ tone: "warm" });
        // ...and so is the wire node the registry handed the default out of.
        expect(TEMPLATE.children?.[1]?.props?.default).toEqual({ tone: "warm" });
    });

    it("seeds a top-level compound field's form value as its own copy of the wire default", () => {
        const node: OrielNode = {
            type: "form",
            props: { action: "/profile", submitLabel: "Save" },
            children: [
                { type: "key-value", props: { name: "meta", label: "Meta", default: { tone: "warm" } } },
            ],
        };

        mount(OrielNodeRenderer, { props: { node } });

        const value = currentForm().meta as Record<string, string>;

        expect(value).toEqual({ tone: "warm" });

        value.tone = "cold";

        expect(node.children?.[0]?.props?.default).toEqual({ tone: "warm" });
    });
});
