<script setup lang="ts">
import { computed, provide } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import type { OrielFormContext, ScopedValidationOutcome } from "@/composables/orielForm";
import { orielFormKey } from "@/composables/orielForm";
import type { FilterFields, TableFilterState } from "@/composables/orielTableState";
import type { OrielNode } from "@/protocol";

/**
 * A schema filter's own schema, rendered in place of the built-in control. A field adapter depends
 * only on the narrow OrielFormContext and can render with no form ancestor, so this component is
 * that ancestor: its own provide(), backed by this filter's slice of the pending buffer (`fields`)
 * rather than an Inertia form.
 *
 * The context has no error bag and no validation, since a filter form is never submitted through
 * Precognition: every error-facing member answers empty, and validateOnly() calls onUnavailable
 * rather than onValid or onInvalid, so a wizard-shaped field inside a filter reads as "cannot
 * check this here" rather than a silent "valid".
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
    setErrors: () => {},
    errorKeysFor: () => [],
    clearErrors: () => {},
    validate: () => {},
    validateOnly: (_patterns: readonly string[], outcome: ScopedValidationOutcome) => {
        outcome.onUnavailable();
    },
};

provide(orielFormKey, context);

// Exposed so a caller (this component's test) can reach the context directly rather than
// reconstruct it or reach into Vue internals.
defineExpose({ context });
</script>

<template>
    <div class="flex flex-col gap-3" data-oriel-filter-schema>
        <OrielNodeRenderer v-for="(node, index) in schema" :key="node.key ?? index" :node="node" />
    </div>
</template>
