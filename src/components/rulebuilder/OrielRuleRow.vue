<script setup lang="ts">
import { computed, provide } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { OrielFormContext, ScopedValidationOutcome } from "@/composables/orielForm";
import { orielFormKey } from "@/composables/orielForm";
import { resolveIcon } from "@/lib/iconRegistry";
import {
    blankSettings,
    type DraftRule,
    findConstraint,
    findOperator,
    INVERSE_SUFFIX,
    settingName,
    settingNodes,
    type WireConstraint,
    type WireSetting,
} from "@/lib/ruleTree";
import type { OrielNode } from "@/protocol";

/**
 * One leaf of the rule tree: the constraint it names, the comparison, and that comparison's
 * settings.
 *
 * Its own component because each row's settings must resolve against its own slice of state, and
 * `provide()` is per instance, so a row in a `v-for` could not scope its context otherwise.
 * `useOrielField` resolves through whatever `orielFormKey` an ancestor provided, so a
 * `text-input`, `date-picker` or `select` renders here without knowing it is in a filter, as in
 * `OrielTableFilterSchema`.
 *
 * The settings nodes come from the wire: the server derives an operator's accepted keys from the
 * list it serializes the controls from (`Operator::settingNames()`), so the client cannot offer a
 * control the boundary would refuse.
 */
const props = defineProps<{
    rule: DraftRule;
    constraints: WireConstraint[];
    disabled?: boolean;
    /** The localized "Condition" label for the operator select. */
    operatorLabel: string;
    /**
     * Applies a change to this rule inside the owner's closure. The row reads `rule` and never
     * writes it; this applier is the list's own narrowed to one leaf.
     */
    mutate: (apply: (rule: DraftRule) => void) => void;
}>();

const constraint = computed(() => findConstraint(props.constraints, props.rule.type));

const operator = computed(() => findOperator(constraint.value, props.rule.operator));

/**
 * Both directions of every operator the constraint offers, as one list. The negation is a
 * `.inverse` suffix on the operator, as in v5, because "Contains" and "Does not contain" are one
 * choice, not two rules, and the boundary parses that suffix. An operator with no `inverseLabel`
 * contributes only its direct reading.
 */
const operatorOptions = computed<{ value: string; label: string }[]>(() =>
    (constraint.value?.operators ?? []).flatMap((candidate) => [
        { value: candidate.name, label: candidate.label },
        ...(candidate.inverseLabel === undefined
            ? []
            : [{ value: `${candidate.name}${INVERSE_SUFFIX}`, label: candidate.inverseLabel }]),
    ]),
);

/**
 * The settings controls, each with a visually hidden label. The server sends a settings node with
 * a `name` and no `label`, since the wire carries vocabulary rather than presentation, so without
 * this the control would have no accessible name. The client supplies one from the setting's name,
 * the string v5 derives its label from, and hides it, since the row reads left to right.
 */
const settingControls = computed<OrielNode[]>(() =>
    settingNodes(operator.value).map((setting: WireSetting): OrielNode => ({
        type: setting.type,
        props: {
            // A placeholder too: a select with nothing chosen paints an empty box
            // indistinguishable from one that failed to load. The server sends none, so the client
            // supplies one, and an author's own placeholder on the settings node still wins the
            // spread below.
            placeholder: labelFor(settingName(setting)),
            ...setting.props,
            label: labelFor(settingName(setting)),
            hiddenLabel: true,
            ...(props.disabled === true ? { disabled: true } : {}),
        },
    })),
);

function labelFor(name: string): string {
    return name === "" ? "" : name.charAt(0).toUpperCase() + name.slice(1);
}

/**
 * This row's settings, as the narrow context every field adapter reads. No error bag and no
 * validation, as for the filter schema: a filter is never submitted through Precognition, and
 * answering `onUnavailable` is honest where "valid" would not be.
 */
const context: OrielFormContext = {
    value: (name) => props.rule.settings[name],
    setValue: (name, value) => {
        props.mutate((rule) => {
            rule.settings[name] = (Array.isArray(value) ? value.map(String) : String(value ?? "")) as string | string[];
        });
    },
    errorFor: () => undefined,
    errorsFor: () => [],
    setErrors: () => {},
    errorKeysFor: () => [],
    clearErrors: () => {},
    validate: () => {},
    validateOnly: (_patterns: readonly string[], outcome: ScopedValidationOutcome) => {
        outcome.onUnavailable();
    },
};

provide(orielFormKey, context);

/**
 * Changing the operator rebuilds the settings from the new operator's declared keys: carrying old
 * keys over would put an undeclared key on the wire, and the boundary refuses a rule whose
 * settings are not exactly the declared set.
 */
function selectOperator(next: unknown): void {
    const name = typeof next === "string" ? next : "";

    if (name === "" || name === props.rule.operator) {
        return;
    }

    props.mutate((rule) => {
        rule.operator = name;
        rule.settings = blankSettings(findOperator(constraint.value, name));
    });
}
</script>

<template>
    <div class="flex flex-wrap items-center gap-2" data-slot="oriel-rule-row">
        <!--
          The same icon the picker showed, so what you chose and what you now read look alike.
          Decorative: the label beside it carries the meaning, and a tree of rules is scanned by
          glyph before it is read.
        -->
        <span class="flex items-center gap-1.5 text-sm font-medium" data-slot="oriel-rule-constraint">
            <component
                :is="resolveIcon(constraint.icon)"
                v-if="constraint?.icon && resolveIcon(constraint.icon)"
                class="text-muted-foreground size-4"
                aria-hidden="true"
            />
            {{ constraint?.label ?? rule.type }}
        </span>

        <Select
            :model-value="rule.operator"
            :disabled="disabled === true"
            @update:model-value="selectOperator"
        >
            <SelectTrigger
                class="w-auto min-w-40"
                :aria-label="operatorLabel"
                data-slot="oriel-rule-operator"
            >
                <SelectValue :placeholder="operatorLabel" />
            </SelectTrigger>

            <SelectContent>
                <SelectItem v-for="option in operatorOptions" :key="option.value" :value="option.value">
                    {{ option.label }}
                </SelectItem>
            </SelectContent>
        </Select>

        <!--
          Each control is wrapped and sized: a field adapter's root is a `Field`, which the
          vendored variants give `w-full` and `*:w-full`, so in this flex row it would claim the
          whole line and drop under the operator select. The wrapper bounds it, keeping full width
          at the narrow breakpoint where stacking is right.

          Keyed by operator as well as row, so switching comparison remounts the controls;
          otherwise a control with internal state (a date picker's parsed value) would survive a
          settings reset and show a value the row no longer holds.
        -->
        <div
            v-for="(node, index) in settingControls"
            :key="`${rule.id}:${rule.operator}:${index}`"
            class="w-full sm:w-56"
            data-slot="oriel-rule-setting"
        >
            <OrielNodeRenderer :node="node" />
        </div>
    </div>
</template>
