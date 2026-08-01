<script setup lang="ts">
import { computed, provide } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import type { OrielFormContext, ScopedValidationOutcome } from "@/composables/orielForm";
import { orielFormKey } from "@/composables/orielForm";
import type { FilterFields, TableFilterState } from "@/composables/orielTableState";
import type { OrielNode } from "@/protocol";

/**
 * A schema filter's own schema (ADR-0051 D1), rendered in place of the
 * built-in control entirely. orielForm.ts's docblock sanctions exactly this
 * shape: a field adapter depends only on the narrow OrielFormContext and
 * "render[s] standalone (no form ancestor)", so this component IS that
 * standalone ancestor — its own provide(), backed by this filter's own slice
 * of the pending buffer (`fields`) rather than an Inertia form.
 *
 * The context carries no error bag and no validation, because a filter form
 * is never submitted through Precognition: every error-facing member answers
 * the empty case, and validateOnly() calls its onUnavailable outcome rather
 * than onValid or onInvalid, so a wizard-shaped field (one that gates a step
 * on a scoped validate-only round trip) rendered inside a filter form reads as
 * "cannot check this here" instead of silently "valid" — a silent no-op there
 * would be worse than answering nothing.
 */
const props = defineProps<{
    filter: TableFilterState;
    fields: FilterFields;
    setFields: (fields: FilterFields) => void;
}>();

const schema = computed<OrielNode[]>(() => props.filter.schema ?? []);

const context: OrielFormContext = {
    value: (name) => props.fields[name],
    setValue: (name, value) => {
        props.setFields({ ...props.fields, [name]: value as FilterFields[string] });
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

// Exposed for the same reason OrielRepeater/OrielBuilder expose their own
// derived surface (precognitionPatterns): a caller — today, only this
// component's own test — can reach the context directly rather than
// reconstructing it or reaching into Vue internals.
defineExpose({ context });
</script>

<template>
    <div class="flex flex-col gap-3" data-oriel-filter-schema>
        <OrielNodeRenderer v-for="(node, index) in schema" :key="node.key ?? index" :node="node" />
    </div>
</template>
