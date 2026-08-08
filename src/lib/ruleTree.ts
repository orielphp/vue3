/**
 * The rule tree the client edits, and the wire tree the server accepts
 * (ADR-0054 D4a/D4b).
 *
 * TWO SHAPES, NOT ONE. A DRAFT is what the reader is editing: it carries a
 * client-minted id so Vue can key a row that has no stable server identity, and
 * it may be INCOMPLETE (an operator whose required setting is still blank). A
 * WIRE node is what the server will accept, and by ADR-0054 D4b an incomplete
 * rule never becomes one. The two are kept apart deliberately, because the
 * moment a draft could be submitted directly the D4b guarantee would rest on
 * every call site remembering to filter rather than on one function.
 *
 * The server refuses whatever it does not recognise, whole (ADR-0054 D2), so
 * every departure here is a departure from a tree that would be REFUSED, never
 * one that would be quietly trimmed on arrival.
 */

/**
 * A leaf on the wire. `settings` is absent exactly when the operator takes none.
 *
 * Spelled as a type ALIAS rather than an interface, and that is load bearing
 * rather than stylistic: TypeScript gives an alias of an object literal an
 * implicit index signature and an interface none, so only the alias is
 * assignable to the generic nested-value type the URL writer and the selection
 * signature both walk. An interface here would have forced an `as unknown` cast
 * at each of those call sites, which is the shape that lets a genuinely wrong
 * value through later.
 */
export type WireRule = {
    type: string;
    operator: string;
    settings?: Record<string, string | string[]>;
};

/** An `or` node: two or more groups, each an AND-list of its own. */
export type WireOrGroup = {
    type: "or";
    groups: { rules: WireNode[] }[];
};

export type WireNode = WireRule | WireOrGroup;

export interface DraftRule {
    id: number;
    kind: "rule";
    /** The constraint name. Always set: a rule is created BY picking one. */
    type: string;
    operator: string;
    /** Keyed by the operator's own setting names, relative (`text`, not `rules.0.settings.text`). */
    settings: Record<string, string | string[]>;
}

export interface DraftGroup {
    id: number;
    rules: DraftNode[];
}

export interface DraftOrGroup {
    id: number;
    kind: "or";
    groups: DraftGroup[];
}

export type DraftNode = DraftRule | DraftOrGroup;

/** The constraint vocabulary as it rides the `rule-builder` node's props. */
export interface WireSetting {
    type: string;
    props?: Record<string, unknown>;
}

export interface WireOperator {
    name: string;
    label: string;
    inverseLabel?: string;
    settings?: WireSetting[];
}

export interface WireConstraint {
    name: string;
    label: string;
    icon?: string;
    operators: WireOperator[];
}

export const OR_TYPE = "or";

/** v5 spells the negated direction as a suffix on the operator, not a sibling flag. */
export const INVERSE_SUFFIX = ".inverse";

// Client-only, never on the wire. A monotonic counter rather than a random id
// because two trees that are equal must key equally across a reseed, and
// randomness would remount every row on every applied-value change.
let nextId = 0;

export function mintId(): number {
    return (nextId += 1);
}

export function isOrGroup(node: DraftNode): node is DraftOrGroup {
    return node.kind === OR_TYPE;
}

export function isWireOrGroup(node: WireNode): node is WireOrGroup {
    return node.type === OR_TYPE;
}

/** The operator name with its `.inverse` decoration stripped. */
export function baseOperatorName(operator: string): string {
    return operator.endsWith(INVERSE_SUFFIX) ? operator.slice(0, -INVERSE_SUFFIX.length) : operator;
}

export function findConstraint(constraints: WireConstraint[], name: string): WireConstraint | undefined {
    return constraints.find((constraint) => constraint.name === name);
}

export function findOperator(constraint: WireConstraint | undefined, operator: string): WireOperator | undefined {
    const base = baseOperatorName(operator);

    return constraint?.operators.find((candidate) => candidate.name === base);
}

/**
 * The settings an operator declares, in order. The server derives the accepted
 * KEYS from this same list (`Operator::settingNames()`), so a control the
 * client renders and a key the boundary accepts cannot drift apart.
 */
export function settingNodes(operator: WireOperator | undefined): WireSetting[] {
    return operator?.settings ?? [];
}

export function settingName(setting: WireSetting): string {
    const name = setting.props?.name;

    return typeof name === "string" ? name : "";
}

/**
 * A fresh rule for a constraint, with its FIRST operator already selected.
 *
 * That default is Filament v5's (`Constraint::getOperatorSelectOptions()` feeds
 * a Select whose `->default(array_key_first(...))` is set, v5.7.6), and it is
 * load bearing rather than cosmetic: it collapses "constraint picked, no
 * operator" out of existence, so the only incomplete state left is a required
 * setting still blank. An operator taking no settings (`isTrue`, `isFilled`)
 * therefore produces a rule that is complete the instant it is added.
 */
export function newRule(constraint: WireConstraint): DraftRule {
    const operator = constraint.operators[0];

    return {
        id: mintId(),
        kind: "rule",
        type: constraint.name,
        operator: operator?.name ?? "",
        settings: blankSettings(operator),
    };
}

export function blankSettings(operator: WireOperator | undefined): Record<string, string | string[]> {
    const settings: Record<string, string | string[]> = {};

    for (const setting of settingNodes(operator)) {
        const name = settingName(setting);

        if (name !== "") {
            settings[name] = setting.props?.multiple === true ? [] : "";
        }
    }

    return settings;
}

/** An `or` node starts with the two empty groups its minimum requires. */
export function newOrGroup(): DraftOrGroup {
    return { id: mintId(), kind: OR_TYPE, groups: [newGroup(), newGroup()] };
}

export function newGroup(): DraftGroup {
    return { id: mintId(), rules: [] };
}

function settingIsFilled(value: string | string[] | undefined): boolean {
    return Array.isArray(value) ? value.length > 0 : typeof value === "string" && value !== "";
}

/**
 * Whether a draft rule is one the server would accept: an operator the
 * constraint offers, and every setting that operator declares carrying
 * something. This is D4b's whole test, and it is deliberately the only one:
 * the boundary re-derives it from the authored vocabulary anyway, so a client
 * check that went further would be guessing at rules it does not own.
 */
export function ruleIsComplete(rule: DraftRule, constraints: WireConstraint[]): boolean {
    const constraint = findConstraint(constraints, rule.type);
    const operator = findOperator(constraint, rule.operator);

    if (constraint === undefined || operator === undefined) {
        return false;
    }

    return settingNodes(operator).every((setting) => settingIsFilled(rule.settings[settingName(setting)]));
}

/**
 * Every incomplete leaf in the tree, at any depth. The count the reader is
 * shown, and the reason the tree they submit can be smaller than the tree they
 * see (ADR-0054 D4b, amended by this session's D2).
 */
export function incompleteRules(nodes: DraftNode[], constraints: WireConstraint[]): DraftRule[] {
    return nodes.flatMap((node) =>
        isOrGroup(node)
            ? node.groups.flatMap((group) => incompleteRules(group.rules, constraints))
            : ruleIsComplete(node, constraints)
                ? []
                : [node],
    );
}

/** Leaf rules at any depth, complete or not. Bounded by `maxRules`. */
export function countRules(nodes: DraftNode[]): number {
    return nodes.reduce(
        (total, node) =>
            total + (isOrGroup(node) ? node.groups.reduce((sum, group) => sum + countRules(group.rules), 0) : 1),
        0,
    );
}

/**
 * The draft tree as the server will read it.
 *
 * Two departures, and both narrow the result set rather than widening it, which
 * is the direction ADR-0054 D2 cares about:
 *
 *  - an INCOMPLETE rule is omitted (D4b);
 *  - an `or` node left with fewer than two non-empty groups is FLATTENED into
 *    the surrounding AND-list rather than dropped. Dropping it would remove a
 *    condition and hand back rows the reader asked to exclude, which is exactly
 *    the widening the boundary exists to prevent; flattening keeps the one
 *    group's rules in force. The server refuses a one-group `or` outright
 *    (`RuleTree::parseOrGroup`), so this is also the only spelling it accepts.
 */
export function serializeTree(nodes: DraftNode[], constraints: WireConstraint[]): WireNode[] {
    return nodes.flatMap((node): WireNode[] => {
        if (!isOrGroup(node)) {
            return ruleIsComplete(node, constraints) ? [serializeRule(node, constraints)] : [];
        }

        const groups = node.groups
            .map((group) => serializeTree(group.rules, constraints))
            .filter((rules) => rules.length > 0);

        if (groups.length === 0) {
            return [];
        }

        if (groups.length === 1) {
            return groups[0] as WireNode[];
        }

        return [{ type: OR_TYPE, groups: groups.map((rules) => ({ rules })) }];
    });
}

function serializeRule(rule: DraftRule, constraints: WireConstraint[]): WireRule {
    const operator = findOperator(findConstraint(constraints, rule.type), rule.operator);
    const declared = settingNodes(operator);

    // `settings` is present exactly when the operator declares keys. The
    // boundary refuses a rule carrying settings an operator does not take AND
    // one missing settings it does, so "exactly" is the only accepted spelling.
    if (declared.length === 0) {
        return { type: rule.type, operator: rule.operator };
    }

    const settings: Record<string, string | string[]> = {};

    for (const setting of declared) {
        const name = settingName(setting);
        const value = rule.settings[name];

        settings[name] = Array.isArray(value) ? value.map(String) : String(value ?? "");
    }

    return { type: rule.type, operator: rule.operator, settings };
}

/**
 * One applied node as chip text (ADR-0054 D3, 2026-08-08).
 *
 * "Name contains api", "Budget is minimum 5000", and an `or` node as
 * "(A and B) or C" — v5's own composition, with the operator label lowercased
 * so it reads as a sentence rather than as three headings.
 *
 * A setting value is resolved through its control's OWN options where it has
 * them, so a select rule reads "Status is Planned" rather than "Status is
 * planned". The server's deleted summary could not do that: it held the coerced
 * value and the option LABELS never left the wire node the client is holding
 * here, which is one more reason the chip belongs on this side.
 */
export function summariseNode(
    node: WireNode,
    constraints: WireConstraint[],
    andWord: string,
    orWord: string,
): string {
    if (isWireOrGroup(node)) {
        return node.groups
            .map((group) => {
                const summary = group.rules
                    .map((rule) => summariseNode(rule, constraints, andWord, orWord))
                    .filter((part) => part !== "")
                    .join(` ${andWord} `);

                return group.rules.length > 1 ? `(${summary})` : summary;
            })
            .filter((part) => part !== "")
            .join(` ${orWord} `);
    }

    const constraint = findConstraint(constraints, node.type);
    const operator = findOperator(constraint, node.operator);

    if (constraint === undefined || operator === undefined) {
        return "";
    }

    const inverse = node.operator.endsWith(INVERSE_SUFFIX);
    const label = (inverse ? (operator.inverseLabel ?? operator.label) : operator.label).toLocaleLowerCase();
    const values = settingNodes(operator)
        .map((setting) => settingSummary(setting, node.settings?.[settingName(setting)]))
        .filter((part) => part !== "");

    return [constraint.label, label, ...values].join(" ");
}

function settingSummary(setting: WireSetting, value: string | string[] | undefined): string {
    const members = Array.isArray(value) ? value : value === undefined ? [] : [value];
    const options = Array.isArray(setting.props?.options) ? (setting.props.options as { value?: unknown; label?: unknown }[]) : [];

    return members
        .map((member) => {
            const option = options.find((candidate) => String(candidate.value) === member);

            return typeof option?.label === "string" ? option.label : member;
        })
        .join(", ");
}

/**
 * The applied wire tree as a draft the reader can edit. The inverse of
 * serializeTree for every tree the server produced, which is what makes an
 * applied query editable rather than only re-runnable.
 *
 * Values arrive COERCED (`RuleTree::toWire()` emits the PHP value, so a month
 * is an int), and they are normalised to strings here because a control binds a
 * string and the query string carries one regardless.
 */
export function hydrateTree(raw: unknown, constraints: WireConstraint[]): DraftNode[] {
    if (!Array.isArray(raw)) {
        return [];
    }

    return raw.flatMap((entry): DraftNode[] => {
        if (typeof entry !== "object" || entry === null) {
            return [];
        }

        const node = entry as Record<string, unknown>;

        if (node.type === OR_TYPE) {
            const groups = Array.isArray(node.groups) ? node.groups : [];

            return [{
                id: mintId(),
                kind: OR_TYPE,
                groups: groups.map((group): DraftGroup => ({
                    id: mintId(),
                    rules: hydrateTree((group as Record<string, unknown> | null)?.rules, constraints),
                })),
            }];
        }

        if (typeof node.type !== "string" || typeof node.operator !== "string") {
            return [];
        }

        const operator = findOperator(findConstraint(constraints, node.type), node.operator);
        const settings = blankSettings(operator);
        const supplied = (node.settings ?? {}) as Record<string, unknown>;

        for (const key of Object.keys(settings)) {
            const value = supplied[key];

            if (Array.isArray(value)) {
                settings[key] = value.map(String);
            } else if (value !== undefined && value !== null) {
                settings[key] = String(value);
            }
        }

        return [{ id: mintId(), kind: "rule", type: node.type, operator: node.operator, settings }];
    });
}
