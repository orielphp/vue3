<script setup lang="ts">
import { computed, ref, watch } from "vue";
import OrielRuleList from "@/components/rulebuilder/OrielRuleList.vue";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { useOrielField } from "@/composables/orielForm";
import { flattenSignature } from "@/lib/filterParams";
import {
    countRules,
    type DraftNode,
    hydrateTree,
    incompleteRules,
    serializeTree,
    type WireConstraint,
    type WireNode,
} from "@/lib/ruleTree";

/**
 * The rule-tree editor (ADR-0054): the client half of the query builder.
 *
 * IT EDITS A DRAFT AND PUBLISHES A WIRE TREE. The reader's tree can hold a rule
 * that is still being written; the tree this field's value holds cannot, because
 * the server refuses an incomplete rule and refuses it WHOLE (ADR-0054 D2/D4b).
 * So the draft is local, `serializeTree` is the one gate between it and the
 * field's value, and the reader is TOLD when the two differ rather than left to
 * infer it from a result set — silent exclusion is the client-side twin of the
 * silent skip the boundary exists to refuse, and v5 does exactly that (its
 * `ruleSchemaPassesValidation()` drops an incomplete rule at compile time with
 * no message, no badge, and no disabled Apply, verified at v5.7.6).
 *
 * IT IS NOT A FORM FIELD IN THE ADR-0043 SENSE. It carries no error bag, is
 * never submitted through Precognition, and owns no `OwnsSubtreeState` guard,
 * because a rule tree is FILTER state: it travels in the query string and comes
 * back as an applied value. That is why it does not ride the Builder machinery
 * even though it looks like it should, and the server-side record says the same
 * from the other side (the Builder's nesting guard exists to refuse exactly the
 * shape v5's own RuleBuilder nests with).
 */
defineOptions({ inheritAttrs: false });

interface Translations {
    addRule: string;
    addGroup: string;
    removeRule: string;
    removeGroup: string;
    constraintPicker: string;
    operatorLabel: string;
    empty: string;
    and: string;
    or: string;
    group: string;
    rule: string;
    maxRulesReached: string;
    incompleteRules: string;
    incompleteRule: string;
}

const props = defineProps<{
    name?: string;
    label?: string;
    helperText?: string;
    hiddenLabel?: boolean;
    disabled?: boolean;
    constraints?: WireConstraint[];
    maxRules?: number;
    maxNestingDepth?: number;
    constraintPickerColumns?: number | Record<string, number>;
    constraintPickerWidth?: string;
    translations?: Partial<Translations>;
}>();

const field = computed(() => props.name ?? "");

// The published tree: the field's value, and exactly what the query string will
// carry. `ownsSubtreeState` marks it as the whole-array owner so a write is not
// mistaken for a scalar edit.
const { model } = useOrielField<WireNode[]>(() => field.value, [], { ownsSubtreeState: true });

const constraints = computed<WireConstraint[]>(() => props.constraints ?? []);

const maxRules = computed(() => props.maxRules ?? 25);

const maxNestingDepth = computed(() => props.maxNestingDepth ?? 3);

function tr(key: string, replacements: Record<string, string> = {}): string {
    const fallback: Translations = {
        addRule: "Add rule",
        addGroup: "Add rule group",
        removeRule: "Remove rule :position",
        removeGroup: "Remove group :position",
        constraintPicker: "Choose an attribute",
        operatorLabel: "Condition",
        empty: "No rules yet.",
        and: "And",
        or: "Or",
        group: "Rule group",
        rule: "Rule :position",
        maxRulesReached: "This query builder allows at most :count rules.",
        incompleteRules: ":count incomplete rules are not applied.",
        incompleteRule: "Incomplete",
    };

    const template = props.translations?.[key as keyof Translations] ?? fallback[key as keyof Translations] ?? key;

    return Object.entries(replacements).reduce(
        (message, [token, value]) => message.replaceAll(`:${token}`, value),
        template,
    );
}

const draft = ref<DraftNode[]>(hydrateTree(model.value, constraints.value));

const published = computed<WireNode[]>(() => serializeTree(draft.value, constraints.value));

/**
 * Republishes on every edit. Deferred filters are the default (ADR-0030 D5), so
 * this writes into the toolbar's PENDING buffer and fires no request; under
 * `liveFilters` it navigates, exactly as every other filter's control does.
 */
watch(published, (next) => {
    model.value = next;
}, { deep: true });

/**
 * Reseeds the draft when the APPLIED value changes underneath it — an Apply, a
 * chip removal, a reset, a back button.
 *
 * The guard is a comparison of the flattened forms rather than a flag, because
 * this watcher and the one above are each other's echo: publishing writes the
 * model, which wakes this one. Comparing what the two actually say settles in
 * one pass, and it uses the SAME flattening the URL writer and the selection
 * signature use, so "these two trees are the same tree" means one thing across
 * the client rather than three.
 */
watch(model, (next) => {
    if (flattenSignature("rules", next as never) === flattenSignature("rules", published.value as never)) {
        return;
    }

    draft.value = hydrateTree(next, constraints.value);
});

/**
 * The one writer of the draft. Every level of the tree reaches this through an
 * applier narrowed to its own slice, so the adapter stays the single owner and
 * no component edits a structure it was handed as a prop.
 */
function mutateDraft(apply: (nodes: DraftNode[]) => void): void {
    apply(draft.value);
}

const ruleCount = computed(() => countRules(draft.value));

const atMaxRules = computed(() => ruleCount.value >= maxRules.value);

const maxRulesNotice = computed(() =>
    atMaxRules.value ? tr("maxRulesReached", { count: String(maxRules.value) }) : undefined,
);

/**
 * The count of rules the reader can see but the server will not receive
 * (ADR-0054 D2, 2026-08-08).
 *
 * It sits at the END of this field, which puts it immediately above the filter
 * form's Apply row in every one of the nine ADR-0051 placements — so the reader
 * meets it in the same glance as the button that would submit the shrunken
 * tree. The per-row marker alone was not enough: in a tree deep enough to
 * scroll, every marker can be off screen while Apply is not, which is exactly
 * when the count matters.
 */
const incompleteCount = computed(() => incompleteRules(draft.value, constraints.value).length);
</script>

<template>
    <Field data-slot="oriel-rule-builder" v-bind="$attrs">
        <FieldLabel v-if="label" :class="hiddenLabel ? 'sr-only' : undefined">
            {{ label }}
        </FieldLabel>

        <p v-if="draft.length === 0" class="text-muted-foreground text-sm" data-slot="oriel-rule-builder-empty">
            {{ tr("empty") }}
        </p>

        <OrielRuleList
            :nodes="draft"
            :constraints="constraints"
            :depth="1"
            :max-nesting-depth="maxNestingDepth"
            :at-max-rules="atMaxRules"
            :constraint-picker-columns="constraintPickerColumns"
            :constraint-picker-width="constraintPickerWidth"
            :disabled="disabled"
            :tr="tr"
            :max-rules-notice="maxRulesNotice"
            :mutate="mutateDraft"
        />

        <p
            v-if="incompleteCount > 0"
            class="text-muted-foreground text-sm"
            role="status"
            data-slot="oriel-rule-builder-incomplete"
        >
            {{ tr("incompleteRules", { count: String(incompleteCount) }) }}
        </p>

        <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
    </Field>
</template>
