<script setup lang="ts">
import { computed, ref, watch } from "vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import OrielRuleList from "@/components/rulebuilder/OrielRuleList.vue";
import { useOrielField } from "@/composables/orielForm";
import type { OrielFieldProps } from "@/lib/fieldProps";
import { flattenSignature } from "@/lib/filterParams";
import type { OrielNode } from "@/protocol";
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
 * The rule-tree editor: the client half of the query builder.
 *
 * It edits a draft and publishes a wire tree. The reader's tree can hold a rule still being
 * written; the field's value cannot, because the server refuses an incomplete rule and refuses the
 * tree whole. So the draft is local, `serializeTree` is the one gate to the field's value, and the
 * reader is told when the two differ. v5 silently drops an incomplete rule at compile time with no
 * message, badge or disabled Apply.
 *
 * It is not a form field in the repeater sense: it carries no error bag, is never submitted
 * through Precognition, and owns no `OwnsSubtreeState` guard, because a rule tree is filter state
 * that travels in the query string. That is why it does not ride the Builder machinery.
 */
defineOptions({ orielReceivesNode: true });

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

const props = defineProps<OrielFieldProps & {
    node?: OrielNode;
    constraints?: WireConstraint[];
    maxRules?: number;
    maxNestingDepth?: number;
    constraintPickerColumns?: number | Record<string, number>;
    constraintPickerWidth?: string;
    translations?: Partial<Translations>;
}>();

const field = computed(() => props.name ?? "");

// The published tree: the field's value and what the query string carries. `ownsSubtreeState`
// marks it as the whole-array owner so a write is not mistaken for a scalar edit.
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
 * Republishes on every edit. Filters are deferred by default, so this writes the toolbar's pending
 * buffer with no request; under `liveFilters` it navigates, as every filter control does.
 */
watch(published, (next) => {
    model.value = next;
}, { deep: true });

/**
 * Reseeds the draft when the applied value changes underneath it: an Apply, a chip removal, a
 * reset, a back button. The guard compares flattened forms rather than a flag, because this
 * watcher and the one above echo each other; it uses the same flattening as the URL writer and the
 * selection signature, so "the same tree" means one thing across the client.
 */
watch(model, (next) => {
    if (flattenSignature("rules", next as never) === flattenSignature("rules", published.value as never)) {
        return;
    }

    draft.value = hydrateTree(next, constraints.value);
});

/**
 * The one writer of the draft. Every level reaches it through an applier narrowed to its slice, so
 * the adapter stays the single owner and no component edits a structure it was handed as a prop.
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
 * The count of rules the reader sees but the server will not receive. It sits at the end of this
 * field, right above the filter form's Apply row in every layout, so the reader meets it beside
 * the button that would submit the shrunken tree; per-row markers can all be scrolled off screen
 * while Apply is not.
 */
const incompleteCount = computed(() => incompleteRules(draft.value, constraints.value).length);
</script>

<template>
    <OrielFieldFrame
        :label-for="false"
        :label="label"
        :hidden-label="hiddenLabel"
        :inline-label="inlineLabel"
        :required="required"
        :helper-text="helperText"
        :hint="hint"
        :hint-icon="hintIcon"
        :hint-icon-tooltip="hintIconTooltip"
        :hint-color="hintColor"
        :extra-field-wrapper-attributes="extraFieldWrapperAttributes"
        :autofocus="autofocus"
        :slots="node?.slots"
    >
        <!--
          The tree has no single control, so the group names itself by the frame's label and is
          described by its helper text, the frame's carve-out for a composite control.
        -->
        <template #control="{ describedBy, labelledBy }">
            <div
                role="group"
                data-slot="oriel-rule-builder"
                :aria-labelledby="labelledBy"
                :aria-describedby="describedBy"
                class="flex flex-col gap-2"
                v-bind="extraInputAttributes"
            >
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
            </div>
        </template>
    </OrielFieldFrame>
</template>
