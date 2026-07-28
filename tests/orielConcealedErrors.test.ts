import { defineComponent, h, nextTick, reactive } from "vue";
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { OrielFormContext } from "@/composables/orielForm";
import { orielFormKey } from "@/composables/orielForm";
import type { ConcealableRegion } from "@/composables/orielConcealedErrors";
import { collectFieldNames, useConcealedErrors } from "@/composables/orielConcealedErrors";
import type { OrielNode } from "@/protocol";
import { defaultRegistry } from "@/registry";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

/*
 * The ADR-0032 T2 contract: a form must never silently hide a validation
 * failure. This is the mechanism's own unit surface, independent of Tabs and
 * Section, because both consume it and the properties that matter (dotted child
 * keys, reveal-on-change-only) are properties of the mechanism.
 */

function field(type: string, name: string): OrielNode {
    return { type, props: { name } };
}

/** A form context over a reactive error bag, mirroring OrielForm's errorsFor. */
function stubForm(errors: Record<string, string>): { errors: Record<string, string>; context: OrielFormContext } {
    const bag = reactive(errors);

    const context: OrielFormContext = {
        value: () => undefined,
        setValue: () => {},
        errorFor: (name) => bag[name],
        errorsFor: (name) => {
            const result: string[] = [];
            const own = bag[name];

            if (own !== undefined) {
                result.push(own);
            }

            for (const [key, message] of Object.entries(bag)) {
                if (key.startsWith(`${name}.`)) {
                    result.push(message);
                }
            }

            return result;
        },
        errorKeysFor: (name) =>
            Object.keys(bag).filter((key) => key === name || key.startsWith(`${name}.`)),
        validate: () => {},
        clearErrors: () => {},
        validateOnly: () => {},
    };

    return { errors: bag, context };
}

/**
 * Mounts the composable inside a host that provides the form context, and
 * records every reveal so the tests can assert both what is marked and what was
 * revealed, in order.
 */
function mountMechanism(regions: ConcealableRegion[], errors: Record<string, string> = {}, provide = true) {
    const revealed: string[] = [];
    const stub = stubForm(errors);
    let erroring: readonly string[] = [];

    const Host = defineComponent({
        setup() {
            const result = useConcealedErrors(
                () => regions,
                () => defaultRegistry(),
                (id) => revealed.push(id),
            );

            return () => {
                erroring = result.erroring.value;

                return h("div");
            };
        },
    });

    const wrapper = mount(Host, {
        global: { provide: provide ? { [orielFormKey as symbol]: stub.context } : {} },
    });

    return { revealed, errors: stub.errors, wrapper, erroring: () => erroring };
}

describe("collectFieldNames", () => {
    it("collects field names the registry knows, at any depth", () => {
        const nodes: OrielNode[] = [
            {
                type: "grid",
                children: [
                    field("text-input", "first_name"),
                    { type: "fieldset", children: [field("tags-input", "skills")] },
                ],
            },
        ];

        expect(collectFieldNames(nodes, defaultRegistry())).toEqual(["first_name", "skills"]);
    });

    it("collects from named slot regions as well as children", () => {
        const nodes: OrielNode[] = [
            { type: "section", slots: { aside: [field("checkbox", "opted_in")] }, children: [field("toggle", "active")] },
        ];

        expect(collectFieldNames(nodes, defaultRegistry())).toEqual(["active", "opted_in"]);
    });

    it("ignores a non-field node that happens to carry a name", () => {
        // A table's name is not a form field name, so matching on "has a name
        // prop" would put it in the error match set.
        const nodes: OrielNode[] = [{ type: "table", props: { name: "users" } }, field("text-input", "email")];

        expect(collectFieldNames(nodes, defaultRegistry())).toEqual(["email"]);
    });
});

describe("useConcealedErrors", () => {
    it("marks nothing and reveals nothing when there are no errors", () => {
        const { revealed, erroring } = mountMechanism([{ id: "one", nodes: [field("text-input", "email")] }]);

        expect(erroring()).toEqual([]);
        expect(revealed).toEqual([]);
    });

    it("reveals the single region carrying an error", async () => {
        const { revealed, errors, erroring } = mountMechanism([
            { id: "one", nodes: [field("text-input", "email")] },
            { id: "two", nodes: [field("text-input", "city")] },
        ]);

        errors.city = "The city is required.";
        await nextTick();

        expect(erroring()).toEqual(["two"]);
        expect(revealed).toEqual(["two"]);
    });

    it("reveals the FIRST erroring region and marks every one of them", async () => {
        const { revealed, errors, erroring } = mountMechanism([
            { id: "one", nodes: [field("text-input", "email")] },
            { id: "two", nodes: [field("text-input", "city")] },
            { id: "three", nodes: [field("text-input", "zip")] },
        ]);

        errors.zip = "Invalid.";
        errors.city = "Invalid.";
        await nextTick();

        // Declaration order, not error-bag order: "two" comes before "three".
        expect(erroring()).toEqual(["two", "three"]);
        expect(revealed).toEqual(["two"]);
    });

    it("matches a dotted child key under its compound field", async () => {
        // The ADR-0027 D2 case: skills.0 fails, and the region owning `skills`
        // must be the one revealed. Matching exact names only would miss it.
        const { revealed, errors, erroring } = mountMechanism([
            { id: "identity", nodes: [field("text-input", "email")] },
            { id: "expertise", nodes: [field("tags-input", "skills")] },
        ]);

        errors["skills.0"] = "Each skill may not be greater than 30 characters.";
        await nextTick();

        expect(erroring()).toEqual(["expertise"]);
        expect(revealed).toEqual(["expertise"]);
    });

    it("does not re-reveal when the erroring set is unchanged, so a manual switch stands", async () => {
        const { revealed, errors } = mountMechanism([
            { id: "one", nodes: [field("text-input", "email")] },
            { id: "two", nodes: [field("text-input", "city")] },
        ]);

        errors.city = "Invalid.";
        await nextTick();
        expect(revealed).toEqual(["two"]);

        // A re-render with the same failures (the user switched tabs, something
        // else re-rendered) must not drag them back.
        errors.city = "Still invalid.";
        await nextTick();

        expect(revealed).toEqual(["two"]);
    });

    it("reveals again when a fresh submit changes which regions fail", async () => {
        const { revealed, errors } = mountMechanism([
            { id: "one", nodes: [field("text-input", "email")] },
            { id: "two", nodes: [field("text-input", "city")] },
        ]);

        errors.city = "Invalid.";
        await nextTick();

        delete errors.city;
        errors.email = "Invalid.";
        await nextTick();

        expect(revealed).toEqual(["two", "one"]);
    });

    it("stops marking once the errors clear", async () => {
        const { errors, erroring } = mountMechanism([{ id: "one", nodes: [field("text-input", "email")] }]);

        errors.email = "Invalid.";
        await nextTick();
        expect(erroring()).toEqual(["one"]);

        delete errors.email;
        await nextTick();

        expect(erroring()).toEqual([]);
    });

    it("is inert with no enclosing form, since there is nothing to conceal a failure from", async () => {
        const { revealed, errors, erroring } = mountMechanism(
            [{ id: "one", nodes: [field("text-input", "email")] }],
            {},
            false,
        );

        errors.email = "Invalid.";
        await nextTick();

        expect(erroring()).toEqual([]);
        expect(revealed).toEqual([]);
    });
});
