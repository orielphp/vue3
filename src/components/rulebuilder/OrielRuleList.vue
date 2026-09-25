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
 * One AND-list of the rule tree, and the recursion itself. The list holds rules and `or` nodes; an
 * `or` node holds groups; a group is a list. This one component calling itself spells that shape,
 * so an affordance added at the root exists at every depth.
 *
 * Depth is passed down rather than derived because the bound is the server's:
 * `RuleTree::parseList()` checks `$depth > $maxNestingDepth` before touching a child, with the
 * root at level 1, so a list at level d may hold an `or` node only while `d < maxNestingDepth`.
 * The client stops offering the affordance exactly where the boundary would refuse it.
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
     * `constraintPickerWidth()`, passed down like `depth` so a nested list draws the same menu the
     * same way.
     */
    constraintPickerColumns?: number | Record<string, number>;
    constraintPickerWidth?: string;
    disabled?: boolean;
    tr: (key: string, replacements?: Record<string, string>) => string;
    /** Rendered under the add controls when the tree is at its rule bound. */
    maxRulesNotice?: string;
    /**
     * This list's dotted position path ("" at the root, "3" inside the third node, "3.2" one
     * further), prefixed onto every position this list names. A bare index is unique only within a
     * list, so at depth three every level would say "Rule 1" and a reader would meet several
     * "Remove rule 1" controls.
     */
    path?: string;
    /**
     * Applies a change to this list inside the owner's closure. The list never writes `nodes`
     * itself: the adapter holds the one draft, and every level reaches it through an applier
     * narrowed to its slice.
     */
    mutate: (apply: (nodes: DraftNode[]) => void) => void;
}>();

const canNest = computed(() => props.depth < props.maxNestingDepth);

const addDisabled = computed(() => props.disabled === true || props.atMaxRules);

const pickerWidth = computed(() => pickerWidthClass(props.constraintPickerWidth, "constraintPickerWidth"));

/*
 * The tracks ride a wrapper inside the menu so the picker's label never becomes a grid cell, as in
 * the Builder. gridColumnsClasses returns track classes only, so `grid` is supplied here.
 */
const pickerGridClasses = computed(() =>
    props.constraintPickerColumns === undefined
        ? undefined
        : ["grid", "gap-1", ...gridColumnsClasses(props.constraintPickerColumns, 1)],
);

/**
 * A nested list's applier, derived from this one's. Every level reads its `nodes` and writes
 * through `mutate`, which reaches the one owner of the draft rather than editing the array it was
 * handed, the shape `useItemCollection` gives the builder and repeater.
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

        // Two groups are an `or`'s minimum: the boundary refuses a one-group `or`, so the
        // affordance closes at two.
        if (node !== undefined && isOrGroup(node) && node.groups.length > 2) {
            node.groups.splice(groupPosition, 1);
        }
    });
}

/** This row's applier, narrowed from the list's to the one leaf it edits. */
function ruleMutator(position: number): (apply: (rule: DraftRule) => void) => void {
    return (apply) => props.mutate((nodes) => {
        const node = nodes[position];

        if (node !== undefined && !isOrGroup(node)) {
            apply(node);
        }
    });
}

/** This node's full path: "Rule 2" at the root, "Rule 3.1.2" at depth three. */
function positionOf(index: number): string {
    const own = String(index + 1);

    return props.path === undefined || props.path === "" ? own : `${props.path}.${own}`;
}

/** Whether a leaf is one the client will actually submit. */
function incomplete(node: DraftNode): boolean {
    return !isOrGroup(node) && !ruleIsComplete(node, props.constraints);
}
</script>

<template>
    <div class="flex flex-col gap-3" data-slot="oriel-rule-list">
        <template v-for="(node, index) in nodes" :key="node.id">
            <!--
              The conjunction between siblings is text, not a border: a list whose relationship is
              conveyed only by spacing reads as an unordered pile to anyone not looking at it. v5
              also spells it as a literal label.
            -->
            <p v-if="index > 0" class="text-muted-foreground text-xs font-medium uppercase" data-slot="oriel-rule-conjunction">
                {{ tr("and") }}
            </p>

            <!--
              A group gets a header rather than a bare bordered box. The name makes the nesting
              legible, since at depth three four stacked borders cannot tell a reader which one
              they are in. And it gives the group's remove control its own home, away from the
              first rule's remove control.
            -->
            <div
                v-if="isOrGroup(node)"
                role="group"
                :aria-label="tr('group', { position: positionOf(index) })"
                class="border-border flex flex-col gap-3 rounded-lg border p-3"
                data-slot="oriel-rule-group"
            >
                <div class="flex items-center justify-between gap-2">
                    <!--
                      The group's own path, not the bare word: "Rule group 3.1" tells a reader
                      which stacked border they are inside.
                    -->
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

                    <!--
                      The nesting step: a left accent rule plus real padding. Border inset alone
                      reads as two boxes that happen to touch rather than one inside the other.
                    -->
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

                <!--
                  A rule whose required setting is blank is not submitted, and says so where the
                  reader is looking. v5 keeps such a rule, applies nothing from it and shows
                  nothing.
                -->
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
              Non-modal: reka's modal dropdown aria-hides the focusable page behind it, failing
              axe's aria-hidden-focus and hiding the table. DismissableLayer still handles Escape
              and outside click.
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
                        <!--
                          The icon is the author's, from the curated registry. There is no server
                          default, so a constraint with no icon() renders its label alone and the
                          menu stays aligned.
                        -->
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
