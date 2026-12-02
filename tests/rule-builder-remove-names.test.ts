import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrielRuleBuilder from "@/components/OrielRuleBuilder.vue";
import { makeStubFormContext, withForm } from "./oriel-form-context";

const rule = (value: string) => ({ type: "name", operator: "equals", settings: { value } });
const alternative = (value: string) => ({ rules: [rule(value)] });
const or = () => ({ type: "or", groups: [alternative("a"), alternative("b"), alternative("c")] });

const CONSTRAINTS = [{ name: "name", label: "Name", operators: [{ name: "equals", label: "Equals", inverseLabel: "Does not equal", settings: [{ type: "text-input", props: { name: "value" } }] }] }];

// R2-08: the remove control of an alternative read the alternative's index as a root position, so two controls that remove different things shared one name.
describe("the rule builder's remove controls", () => {
    it("name every group and alternative they remove by its own path", () => {
        const { context } = makeStubFormContext({ rules: [rule("x"), or(), or()] });
        const wrapper = mount(OrielRuleBuilder, { props: { name: "rules", constraints: CONSTRAINTS, maxNestingDepth: 3 }, ...withForm(context) });

        const groups = wrapper.findAll('[data-slot="oriel-rule-remove"]').map((button) => button.attributes("aria-label"));
        const alternatives = wrapper.findAll('[data-slot="oriel-rule-group-remove"]').map((button) => button.attributes("aria-label"));

        expect(alternatives).toHaveLength(6);
        expect(new Set([...groups, ...alternatives]).size).toBe(groups.length + alternatives.length);
    });
});
