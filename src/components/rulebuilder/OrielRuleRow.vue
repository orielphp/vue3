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
 * One leaf of the rule tree (ADR-0054): the constraint it names, the comparison
 * it makes, and that comparison's own settings.
 *
 * It is its own component for one structural reason: each row's settings must
 * resolve against ITS OWN slice of state, and `provide()` is per component
 * instance, so a row rendered in a `v-for` inside the list could not scope its
 * own context. That is the same reason `OrielTableFilterSchema` exists one
 * level out, and it uses the same seam: `useOrielField` resolves through
 * whatever `orielFormKey` its ancestor provided, so a `text-input`, a
 * `date-picker` or a `select` node renders here with no knowledge that it is
 * inside a filter rather than a form.
 *
 * The settings NODES come from the wire vocabulary rather than from this row,
 * which is what keeps the control and the boundary in step: the server derives
 * an operator's accepted keys from the same list it serialises the controls
 * from (`Operator::settingNames()`), so the client cannot offer a control the
 * boundary would refuse.
 */
const props = defineProps<{
    rule: DraftRule;
    constraints: WireConstraint[];
    disabled?: boolean;
    /** The localized "Condition" label for the operator select. */
    operatorLabel: string;
    /**
     * Applies a change to THIS rule, inside the owner's closure. The row reads
     * `rule` and never writes to it: the adapter holds the one draft, and this
     * applier is the list's own narrowed to a single leaf.
     */
    mutate: (apply: (rule: DraftRule) => void) => void;
}>();

const constraint = computed(() => findConstraint(props.constraints, props.rule.type));

const operator = computed(() => findOperator(constraint.value, props.rule.operator));

/**
 * Both directions of every operator the constraint offers, as one list. v5
 * spells the negation as a `.inverse` suffix on the operator rather than a
 * sibling flag, because the two readings are ONE choice to the reader
 * ("Contains" / "Does not contain"), not two rules — and the boundary parses
 * that suffix, so it is the wire's own vocabulary rather than a UI convention.
 * An operator with no `inverseLabel` contributes only its direct reading.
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
 * The settings controls, each decorated with a visually hidden label.
 *
 * The server sends a settings node with a `name` and no `label`, because a
 * label is presentation and the wire carries vocabulary. Left bare, the control
 * would render with no accessible name at all, which axe fails and a screen
 * reader reads as an unlabelled edit box sitting after two other controls. So
 * the client supplies one from the setting's own name — the same string v5
 * derives its label from — and hides it visually, since the row already reads
 * its meaning left to right.
 */
const settingControls = computed<OrielNode[]>(() =>
    settingNodes(operator.value).map((setting: WireSetting): OrielNode => ({
        type: setting.type,
        props: {
            // A placeholder as well as the hidden label, and for a different
            // reason than the label's. A select with nothing chosen paints an
            // EMPTY box: no text, no cue, indistinguishable from a control that
            // failed to load its options. The server sends no placeholder
            // because the wire carries vocabulary rather than presentation, so
            // the client supplies one — and an author's own placeholder, when
            // the settings node carries one, still wins the spread below.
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
 * This row's settings, as the narrow context every field adapter reads. No
 * error bag and no validation, for the same reason the filter schema above has
 * none: a filter is never submitted through Precognition, and answering
 * `onUnavailable` is honest where answering "valid" would not be.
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
    errorKeysFor: () => [],
    clearErrors: () => {},
    validate: () => {},
    validateOnly: (_patterns: readonly string[], outcome: ScopedValidationOutcome) => {
        outcome.onUnavailable();
    },
};

provide(orielFormKey, context);

/**
 * Changing the operator rebuilds the settings from the NEW operator's declared
 * keys. Carrying the old keys over would put a key the new operator does not
 * declare on the wire, and the boundary refuses a rule whose settings are not
 * exactly the declared set — so the whole tree would be refused because of a
 * key the reader never typed.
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
        <!-- The same icon the picker showed, so the thing you chose and the
        thing you are now reading look alike. Decorative: the label beside it
        carries the meaning, and a tree of a dozen rules is scanned by glyph
        long before it is read word by word. -->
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
            Each control is WRAPPED and sized. A field adapter's root is a
            `Field`, which the vendored variants give `w-full` plus `*:w-full`,
            so dropped straight into this flex row it claims the whole line and
            pushes itself under the operator select — a rule that reads as two
            rows instead of one sentence. The wrapper bounds it at a width the
            row can hold, and keeps the full-width behaviour at the narrow
            breakpoint where stacking is the right answer anyway.

            Keyed by the operator as well as the row, so switching comparison
            REMOUNTS the controls. Without that, a control holding its own
            internal state (a date picker's parsed value) would survive a change
            that reset the settings underneath it and paint a value this row no
            longer holds.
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
