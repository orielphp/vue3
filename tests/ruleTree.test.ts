import { beforeAll, describe, expect, it } from "vitest";
import { flattenParams, flattenSignature } from "@/lib/filterParams";
import {
    countRules,
    hydrateTree,
    incompleteRules,
    newOrGroup,
    newRule,
    serializeTree,
    countWireRules,
    type WireConstraint,
    type WireNode,
} from "@/lib/ruleTree";
import { describeWithFixtures, loadFixture } from "./fixtures";

// The vocabulary the server actually sends, read from the fixture rather than
// hand-written here: the fixture is the spec, and a hand-written copy of it is
// the thing that goes stale without failing.
let constraints: WireConstraint[] = [];

function loadConstraints(): void {
    constraints = loadFixture<{ props: { constraints: WireConstraint[] } }>("nodes/rule-builder.json").props.constraints;
}

/**
 * A tree in the exact shape `RuleTree::toWire()` produces: `settings` absent on
 * an operator that takes none, `groups[n].rules` inside an `or`, and no `data`
 * wrapper anywhere.
 */
const serverTree: WireNode[] = [
    { type: "name", operator: "contains", settings: { text: "api" } },
    {
        type: "or",
        groups: [
            { rules: [{ type: "budget", operator: "isMin", settings: { number: "5000" } }] },
            { rules: [{ type: "status", operator: "is", settings: { value: "planned" } }] },
        ],
    },
    { type: "is_featured", operator: "isTrue.inverse" },
];

describeWithFixtures("the rule tree round trip", () => {
    beforeAll(loadConstraints);

    // THE PIN. A tree the server generated must survive the client unchanged,
    // because the client is what resubmits it: anything the round trip loses is
    // a rule the reader applied and then silently stopped applying, and anything
    // it ADDS is a key the boundary refuses the whole tree for.
    it("round-trips a server-generated tree through the client and back", () => {
        expect(serializeTree(hydrateTree(serverTree, constraints), constraints)).toEqual(serverTree);
    });

    it("keeps settings absent on an operator that declares none", () => {
        const [rule] = serializeTree(hydrateTree([serverTree[2] as WireNode], constraints), constraints);

        expect(rule).not.toHaveProperty("settings");
    });

    it("normalises a coerced value to the string a query string carries", () => {
        const coerced: WireNode[] = [{ type: "due_date", operator: "isMonth", settings: { month: 5 as unknown as string } }];

        expect(serializeTree(hydrateTree(coerced, constraints), constraints)).toEqual([
            { type: "due_date", operator: "isMonth", settings: { month: "5" } },
        ]);
    });

    it("drops a node the vocabulary does not describe rather than carrying it back out", () => {
        const unknown: WireNode[] = [{ type: "password_hash", operator: "contains", settings: { text: "a" } }];

        expect(serializeTree(hydrateTree(unknown, constraints), constraints)).toEqual([]);
    });
});

describeWithFixtures("the incomplete rule (D4b, D2)", () => {
    beforeAll(loadConstraints);

    it("omits a rule whose required setting is blank, and counts it", () => {
        const draft = [newRule(constraints[0] as WireConstraint)];

        expect(serializeTree(draft, constraints)).toEqual([]);
        expect(incompleteRules(draft, constraints)).toHaveLength(1);
    });

    // The positive control the suppression assertion above needs: the same rule
    // WITH its setting filled does reach the wire, so "omitted" cannot pass
    // because serialization is simply broken.
    it("submits the same rule once its setting is filled", () => {
        const rule = newRule(constraints[0] as WireConstraint);
        rule.settings.text = "api";

        expect(serializeTree([rule], constraints)).toEqual([{ type: "name", operator: "contains", settings: { text: "api" } }]);
        expect(incompleteRules([rule], constraints)).toHaveLength(0);
    });

    it("counts an incomplete rule nested inside an or group", () => {
        const group = newOrGroup();
        group.groups[0]?.rules.push(newRule(constraints[0] as WireConstraint));

        expect(incompleteRules([group], constraints)).toHaveLength(1);
        expect(countRules([group])).toBe(1);
    });

    // Flattens rather than drops: an `or` left with one usable group still constrains the query,
    // and dropping the node would return rows the reader excluded, the widening the boundary
    // exists to prevent.
    it("flattens an or group that has only one non-empty group", () => {
        const group = newOrGroup();
        const rule = newRule(constraints[0] as WireConstraint);
        rule.settings.text = "api";
        group.groups[0]?.rules.push(rule);

        expect(serializeTree([group], constraints)).toEqual([
            { type: "name", operator: "contains", settings: { text: "api" } },
        ]);
    });

    it("drops an or group with no usable rule at all", () => {
        expect(serializeTree([newOrGroup()], constraints)).toEqual([]);
    });
});

describe("the query-string dialect (D4a)", () => {
    it("writes the ADR-0054 bracket path for a leaf", () => {
        expect(flattenParams("filter[q][rules]", [serverTree[0]] as never)).toEqual({
            "filter[q][rules][0][type]": "name",
            "filter[q][rules][0][operator]": "contains",
            "filter[q][rules][0][settings][text]": "api",
        });
    });

    it("indexes an or node's groups and their rules", () => {
        expect(flattenParams("filter[q][rules]", [serverTree[1]] as never)).toEqual({
            "filter[q][rules][0][type]": "or",
            "filter[q][rules][0][groups][0][rules][0][type]": "budget",
            "filter[q][rules][0][groups][0][rules][0][operator]": "isMin",
            "filter[q][rules][0][groups][0][rules][0][settings][number]": "5000",
            "filter[q][rules][0][groups][1][rules][0][type]": "status",
            "filter[q][rules][0][groups][1][rules][0][operator]": "is",
            "filter[q][rules][0][groups][1][rules][0][settings][value]": "planned",
        });
    });
});

describe("the selection signature (the ADR-0050 interpolation lesson)", () => {
    // `[...value].join(",")` over a list of objects yields "[object Object],[object Object]", so
    // two different trees would share a signature and a selection would survive a filter change
    // that no longer described it. Two trees differing only in a leaf's value must differ here.
    it("distinguishes two trees that differ only in one setting", () => {
        const other: WireNode[] = [{ type: "name", operator: "contains", settings: { text: "renderer" } }];

        expect(flattenSignature("", { rules: [serverTree[0]] } as never))
            .not.toBe(flattenSignature("", { rules: other } as never));
    });

    it("is stable across key order", () => {
        const reordered: WireNode[] = [{ operator: "contains", settings: { text: "api" }, type: "name" } as WireNode];

        expect(flattenSignature("", { rules: reordered } as never))
            .toBe(flattenSignature("", { rules: [serverTree[0]] } as never));
    });
});

describe("the badge's rule count (ADR-0097 D2)", () => {
    it("counts the leaf rules of an applied tree, through every OR group, as v5's countRules() does", () => {
        const tree = [
            { type: "name", operator: "contains", settings: { text: "api" } },
            {
                type: "or",
                groups: [
                    { rules: [{ type: "status", operator: "is", settings: { value: "active" } }, { type: "budget", operator: "isMin", settings: { number: "5" } }] },
                    { rules: [{ type: "is_featured", operator: "isTrue" }] },
                ],
            },
        ];

        expect(countWireRules(tree)).toBe(4);
        expect(countWireRules(undefined)).toBe(0);
        expect(countWireRules("not a tree")).toBe(0);
    });
});
