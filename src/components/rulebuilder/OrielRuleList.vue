<script setup lang="ts">
import { Plus, X } from "@lucide/vue";
import { computed } from "vue";
import OrielRuleRow from "@/components/rulebuilder/OrielRuleRow.vue";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { gridColumnsClasses } from "@/lib/gridClasses";
import { resolveIcon } from "@/lib/iconRegistry";
import { pickerWidthClass } from "@/lib/pickerWidth";
import {
    type DraftNode,
    type DraftRule,
    isOrGroup,
    newGroup,
    newOrGroup,
    newRule,
    ruleIsComplete,
    type WireConstraint,
} from "@/lib/ruleTree";

/**
 * One AND-list of the rule tree, and the recursion itself (ADR-0054 D1).
 *
 * The list holds rules and `or` nodes; an `or` node holds groups; a group IS a
 * list. That two-level recursion is the whole shape, and it is spelled with
 * this one component calling itself rather than with a second component per
 * level, so an affordance added at the root is an affordance at every depth by
 * construction.
 *
 * DEPTH is passed down rather than derived, because the bound belongs to the
 * server: `RuleTree::parseList()` checks `$depth > $maxNestingDepth` BEFORE it
 * touches a child, with the root list at level 1, so a list at level d may hold
 * an `or` node only while `d < maxNestingDepth`. The client stops offering the
 * affordance at exactly the point the boundary would refuse it, which is what
 * keeps "the button was there" from ever meaning "and the tree was rejected".
 */
const props = defineProps<{
    nodes: DraftNode[];
    constraints: WireConstraint[];
    depth: number;
    maxNestingDepth: number;
    /** True once the tree holds `maxRules` leaves; every add-rule affordance closes. */
    atMaxRules: boolean;
    /**
     * The constraint menu's layout, v5's `constraintPickerColumns()` and
     * `constraintPickerWidth()`. Passed down the recursion rather than injected,
     * for the reason `depth` is: a nested list draws the same menu, so it has to
     * draw it the same way or the tree would change shape with its depth.
     */
    constraintPickerColumns?: number | Record<string, number>;
    constraintPickerWidth?: string;
    disabled?: boolean;
    tr: (key: string, replacements?: Record<string, string>) => string;
    /** Rendered under the add controls when the tree is at its rule bound. */
    maxRulesNotice?: string;
    /**
     * This list's dotted position path ("" at the root, "3" inside the third
     * node, "3.2" one level further in), prefixed onto every position this list
     * names (ADR-0054 D4, 2026-08-08).
     *
     * It exists because a bare index is ambiguous the moment the tree nests: at
     * depth three every level rendered its own "Rule 1", so a reader met three
     * controls all called "Remove rule 1" and four stacked borders that each
     * said only "RULE GROUP". Position alone is only unique WITHIN a list, and
     * the reader is looking at the whole tree.
     */
    path?: string;
    /**
     * Applies a change to THIS list, inside the owner's closure. The list never
     * writes to `nodes` itself: the adapter holds the one draft, and every level
     * reaches it through an applier narrowed to its own slice.
     */
    mutate: (apply: (nodes: DraftNode[]) => void) => void;
}>();

const canNest = computed(() => props.depth < props.maxNestingDepth);

const addDisabled = computed(() => props.disabled === true || props.atMaxRules);

const pickerWidth = computed(() => pickerWidthClass(props.constraintPickerWidth, "constraintPickerWidth"));

/*
 * The tracks ride a wrapper INSIDE the menu so the picker's own label never
 * becomes a grid cell, which is the Builder's lesson carried across rather than
 * relearned. gridColumnsClasses returns the track classes only, so `grid` is
 * supplied here (ADR-0063: every consumer owns its own display).
 */
const pickerGridClasses = computed(() =>
    props.constraintPickerColumns === undefined
        ? undefined
        : ["grid", "gap-1", ...gridColumnsClasses(props.constraintPickerColumns, 1)],
);

/**
 * A nested list's own applier, derived from this one's.
 *
 * Every level reads its `nodes` and writes through `mutate`, which reaches back
 * to the ONE owner of the draft (the adapter's own ref) rather than editing the
 * array it was handed. That is unidirectional flow spelled for a recursive
 * structure, and it is the same shape `useItemCollection` gives the builder and
 * the repeater: the collection owns the array and the children get functions.
 */
function groupMutator(position: number, groupPosition: number): (apply: (nodes: DraftNode[]) => void) => void {
    return (apply) => props.mutate((nodes) => {
        const node = nodes[position];
        const group = node !== undefined && isOrGroup(node) ? node.groups[groupPosition] : undefined;

        if (group !== undefined) {
            apply(group.rules);
        }
    });
}

function addRule(constraint: WireConstraint): void {
    props.mutate((nodes) => nodes.push(newRule(constraint)));
}

function addOrGroup(): void {
    props.mutate((nodes) => nodes.push(newOrGroup()));
}

function removeNode(position: number): void {
    props.mutate((nodes) => nodes.splice(position, 1));
}

function addAlternative(position: number): void {
    props.mutate((nodes) => {
        const node = nodes[position];

        if (node !== undefined && isOrGroup(node)) {
            node.groups.push(newGroup());
        }
    });
}

function removeAlternative(position: number, groupPosition: number): void {
    props.mutate((nodes) => {
        const node = nodes[position];

        // Two groups are an `or`'s minimum: the boundary refuses a one-group
        // `or` outright, so the affordance closes at two rather than letting the
        // reader build a tree the server will not take.
        if (node !== undefined && isOrGroup(node) && node.groups.length > 2) {
            node.groups.splice(groupPosition, 1);
        }
    });
}

/** This row's own applier, narrowed from the list's to the one leaf it edits. */
function ruleMutator(position: number): (apply: (rule: DraftRule) => void) => void {
    return (apply) => props.mutate((nodes) => {
        const node = nodes[position];

        if (node !== undefined && !isOrGroup(node)) {
            apply(node);
        }
    });
}

/** This node's full path, so "Rule 2" at the root and "Rule 3.1.2" at depth three. */
function positionOf(index: number): string {
    const own = String(index + 1);

    return props.path === undefined || props.path === "" ? own : `${props.path}.${own}`;
}

/** Whether a leaf is one the client will actually submit (ADR-0054 D4b/D2). */
function incomplete(node: DraftNode): boolean {
    return !isOrGroup(node) && !ruleIsComplete(node, props.constraints);
}
</script>

<template>
    <div class="flex flex-col gap-3" data-slot="oriel-rule-list">
        <template v-for="(node, index) in nodes" :key="node.id">
            <!--
                The conjunction between siblings is TEXT, not a border. A rule
                list whose relationship is conveyed only by spacing reads as an
                unordered pile to anyone not looking at it, and v5 spells it the
                same way (a literal label between items rather than a styled
                divider alone).
            -->
            <p v-if="index > 0" class="text-muted-foreground text-xs font-medium uppercase" data-slot="oriel-rule-conjunction">
                {{ tr("and") }}
            </p>

            <!--
                A group gets a HEADER rather than a bare bordered box, and both
                halves of it earn their place. The name makes the nesting
                legible: at depth three a reader looking at four stacked borders
                cannot tell which one they are inside, and a border is the only
                other cue. And it gives the group's own remove control an
                unambiguous home — floated into the card's corner it landed
                within a few pixels of the FIRST RULE's remove control, so the
                two dismissals of very different scopes sat side by side.
            -->
            <div
                v-if="isOrGroup(node)"
                role="group"
                :aria-label="tr('group', { position: positionOf(index) })"
                class="border-border flex flex-col gap-3 rounded-lg border p-3"
                data-slot="oriel-rule-group"
            >
                <div class="flex items-center justify-between gap-2">
                    <!-- The group's own PATH, not the bare word (ADR-0054 D4).
                    "Rule group 3.1" tells a reader at depth three which of four
                    stacked borders they are inside; "Rule group" told them
                    nothing, because every level said it. -->
                    <span class="text-muted-foreground text-xs font-medium uppercase" data-slot="oriel-rule-group-label">
                        {{ tr("group") }} {{ positionOf(index) }}
                    </span>

                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        :disabled="disabled === true"
                        :aria-label="tr('removeGroup', { position: positionOf(index) })"
                        data-slot="oriel-rule-remove"
                        @click="removeNode(index)"
                    >
                        <X class="size-4" aria-hidden="true" />
                    </Button>
                </div>

                <template v-for="(group, groupIndex) in node.groups" :key="group.id">
                    <p
                        v-if="groupIndex > 0"
                        class="text-muted-foreground text-xs font-medium uppercase"
                        data-slot="oriel-rule-disjunction"
                    >
                        {{ tr("or") }}
                    </p>

                    <!-- The nesting STEP: a left accent rule plus real padding.
                    Border inset alone gave 13px between levels (measured 928px
                    at left 176 outside, 902px at left 189 inside), which reads
                    as two boxes that happen to touch rather than as one inside
                    the other. -->
                    <div
                        class="border-muted-foreground/25 flex items-start gap-2 border-s-2 ps-3"
                        :data-alternative="groupIndex"
                    >
                        <OrielRuleList
                            :nodes="group.rules"
                            :constraints="constraints"
                            :depth="depth + 1"
                            :max-nesting-depth="maxNestingDepth"
                            :at-max-rules="atMaxRules"
                            :constraint-picker-columns="constraintPickerColumns"
                            :constraint-picker-width="constraintPickerWidth"
                            :disabled="disabled"
                            :tr="tr"
                            :path="`${positionOf(index)}.${groupIndex + 1}`"
                            :mutate="groupMutator(index, groupIndex)"
                            class="grow"
                        />

                        <Button
                            v-if="node.groups.length > 2"
                            type="button"
                            variant="ghost"
                            size="icon"
                            :disabled="disabled === true"
                            :aria-label="tr('removeGroup', { position: positionOf(groupIndex) })"
                            data-slot="oriel-rule-group-remove"
                            @click="removeAlternative(index, groupIndex)"
                        >
                            <X class="size-4" aria-hidden="true" />
                        </Button>
                    </div>
                </template>

                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="w-fit"
                    :disabled="addDisabled"
                    data-slot="oriel-rule-add-alternative"
                    @click="addAlternative(index)"
                >
                    <Plus class="size-4" aria-hidden="true" />
                    {{ tr("or") }}
                </Button>
            </div>

            <div
                v-else
                role="group"
                :aria-label="tr('rule', { position: positionOf(index) })"
                class="flex items-center gap-2"
                data-slot="oriel-rule"
            >
                <OrielRuleRow
                    :rule="node"
                    :constraints="constraints"
                    :disabled="disabled"
                    :operator-label="tr('operatorLabel')"
                    :mutate="ruleMutator(index)"
                    class="grow"
                />

                <!-- ADR-0054 D2 (2026-08-08). A rule whose required setting is
                still blank is NOT submitted, and says so where the reader is
                looking rather than only in a count further down. v5 keeps such
                a rule, applies nothing from it, and shows nothing at all. -->
                <span
                    v-if="incomplete(node)"
                    class="text-muted-foreground shrink-0 text-xs font-medium uppercase"
                    data-slot="oriel-rule-incomplete"
                >
                    {{ tr("incompleteRule") }}
                </span>

                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    :disabled="disabled === true"
                    :aria-label="tr('removeRule', { position: positionOf(index) })"
                    data-slot="oriel-rule-remove"
                    @click="removeNode(index)"
                >
                    <X class="size-4" aria-hidden="true" />
                </Button>
            </div>
        </template>

        <div class="flex flex-wrap gap-2">
            <!--
                Non-modal, the ADR-0015 finding reused by the builder's own
                picker: reka's modal dropdown aria-hides the focusable page
                behind it, which fails axe's aria-hidden-focus and, on a table
                page, hides the table. DismissableLayer still handles Escape and
                outside click.
            -->
            <DropdownMenu :modal="false">
                <DropdownMenuTrigger as-child>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        :disabled="addDisabled"
                        data-slot="oriel-rule-add"
                    >
                        <Plus class="size-4" aria-hidden="true" />
                        {{ tr("addRule") }}
                    </Button>
                </DropdownMenuTrigger>

                <DropdownMenuContent align="start" data-slot="oriel-rule-picker" :class="pickerWidth">
                    <DropdownMenuLabel>{{ tr("constraintPicker") }}</DropdownMenuLabel>

                    <div :class="pickerGridClasses" data-slot="oriel-rule-picker-items">
                        <!-- The icon is the author's, resolved through the ADR-0024
                        D3 curated registry. There is no server default (ADR-0054
                        D3), so a constraint with no icon() renders its label alone
                        and the menu stays aligned either way. -->
                        <DropdownMenuItem
                            v-for="constraint in constraints"
                            :key="constraint.name"
                            :data-constraint="constraint.name"
                            @select="addRule(constraint)"
                        >
                            <component
                                :is="resolveIcon(constraint.icon)"
                                v-if="constraint.icon && resolveIcon(constraint.icon)"
                                class="size-4"
                                aria-hidden="true"
                            />
                            {{ constraint.label }}
                        </DropdownMenuItem>
                    </div>
                </DropdownMenuContent>
            </DropdownMenu>

            <Button
                v-if="canNest"
                type="button"
                variant="outline"
                size="sm"
                :disabled="addDisabled"
                data-slot="oriel-rule-add-group"
                @click="addOrGroup()"
            >
                <Plus class="size-4" aria-hidden="true" />
                {{ tr("addGroup") }}
            </Button>
        </div>

        <p v-if="maxRulesNotice" class="text-muted-foreground text-sm" data-slot="oriel-rule-max">
            {{ maxRulesNotice }}
        </p>
    </div>
</template>
