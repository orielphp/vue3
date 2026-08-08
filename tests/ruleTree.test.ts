import { describe, expect, it } from "vitest";
import { flattenParams, flattenSignature } from "@/lib/filterParams";
import {
    countRules,
    hydrateTree,
    incompleteRules,
    newOrGroup,
    newRule,
    serializeTree,
    summariseNode,
    type WireConstraint,
    type WireNode,
} from "@/lib/ruleTree";
import { loadFixture } from "./fixtures";

// The vocabulary the server actually sends, read from the fixture rather than
// hand-written here: the fixture is the spec, and a hand-written copy of it is
// the thing that goes stale without failing.
const fixture = loadFixture<{ props: { constraints: WireConstraint[]; translations: Record<string, string> } }>(
    "nodes/rule-builder.json",
);

const constraints = fixture.props.constraints;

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

describe("the rule tree round trip", () => {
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

describe("the incomplete rule (D4b, D2)", () => {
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

    // FLATTENS rather than drops. An `or` left with one usable group still
    // constrains the query by that group; dropping the node would return rows
    // the reader asked to exclude, which is the widening ADR-0054 D2 exists to
    // prevent, while flattening only ever narrows.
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
    // The defect this closes: `[...value].join(",")` over a list of objects
    // yields "[object Object],[object Object]", so two DIFFERENT trees produced
    // the identical signature and a selection survived a filter change that no
    // longer described it. Two trees differing only in a leaf's value must
    // differ here.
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

describe("the chip summary (D3)", () => {
    it("reads a leaf as a sentence", () => {
        expect(summariseNode(serverTree[0] as WireNode, constraints, "And", "Or")).toBe("Name contains api");
    });

    it("reads the inverse direction through the operator's inverse label", () => {
        expect(summariseNode(serverTree[2] as WireNode, constraints, "And", "Or")).toBe("Is featured is false");
    });

    it("resolves a select value through its own options rather than printing the raw value", () => {
        const rule: WireNode = { type: "status", operator: "is", settings: { value: "planned" } };

        expect(summariseNode(rule, constraints, "And", "Or")).toBe("Status is Planned");
    });

    it("joins an or node's groups, parenthesising a group that holds more than one rule", () => {
        const nested: WireNode = {
            type: "or",
            groups: [
                {
                    rules: [
                        { type: "name", operator: "contains", settings: { text: "api" } },
                        { type: "status", operator: "is", settings: { value: "active" } },
                    ],
                },
                { rules: [{ type: "budget", operator: "isMin", settings: { number: "5000" } }] },
            ],
        };

        expect(summariseNode(nested, constraints, "And", "Or"))
            .toBe("(Name contains api And Status is Active) Or Budget is minimum 5000");
    });
});
