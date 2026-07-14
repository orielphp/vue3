<script lang="ts">
// OrielForm builds its Inertia form state by walking its wire subtree, so
// it needs the raw node, not just the rendered children. This marker opts
// it into receiving that node from OrielNodeRenderer. inheritAttrs is off
// so unknown wire attrs never leak onto the <form> element.
export default {
    orielReceivesNode: true,
    inheritAttrs: false,
};
</script>

<script setup lang="ts">
import { useForm } from "@inertiajs/vue3";
import { provide } from "vue";
import { Button } from "@/components/ui/button";
import type { OrielFormContext } from "../composables/orielForm";
import { orielFormKey } from "../composables/orielForm";
import type { OrielNode } from "../protocol";

const props = withDefaults(
    defineProps<{
        node: OrielNode;
        action?: string;
        method?: string;
        submitLabel?: string;
        id?: string;
        resetOnSuccess?: boolean;
    }>(),
    { submitLabel: "Submit", method: "post" },
);

// A text-like field defaults to "", a checkbox to false. The whole subtree
// is walked because fields may sit inside layout containers (cards, stacks)
// rather than being direct children of the form.
type FieldValue = string | number | boolean;

const FIELD_DEFAULTS: Record<string, (node: OrielNode) => FieldValue> = {
    "text-input": (node) => (node.props?.default as string | undefined) ?? "",
    "textarea": (node) => (node.props?.default as string | undefined) ?? "",
    "select": (node) => (node.props?.default as string | number | undefined) ?? "",
    "checkbox": (node) => (node.props?.default as boolean | undefined) ?? false,
    "toggle": (node) => (node.props?.default as boolean | undefined) ?? false,
};

function collectFieldData(node: OrielNode, into: Record<string, FieldValue>): void {
    const collect = FIELD_DEFAULTS[node.type];
    const name = node.props?.name;

    if (collect && typeof name === "string") {
        into[name] = collect(node);
    }

    for (const child of node.children ?? []) {
        collectFieldData(child, into);
    }

    for (const region of Object.values(node.slots ?? {})) {
        for (const child of region) {
            collectFieldData(child, into);
        }
    }
}

const initialData: Record<string, FieldValue> = {};
collectFieldData(props.node, initialData);

const method = (props.method ?? "post") as "post" | "put" | "patch" | "delete";
const form = useForm(method, props.action ?? "", initialData);

// The one live-validation debounce for the whole form; a live field just
// asks the form to validate on blur or change and Inertia handles timing.
form.setValidationTimeout(600);

// The form proxy is read fresh on every access: Inertia may replace the
// whole errors object on a validation round trip, so capturing it once
// would go stale.
const fields = form as unknown as Record<string, unknown>;

const context: OrielFormContext = {
    value: (name) => fields[name],
    setValue: (name, value) => {
        fields[name] = value;
    },
    errorFor: (name) => (form.errors as Record<string, string | undefined>)[name],
    validate: (name) => {
        form.validate(name);
    },
};

provide(orielFormKey, context);

function onSubmit(): void {
    form.submit({
        preserveScroll: true,
        onSuccess: () => {
            if (props.resetOnSuccess) {
                form.reset();
            }
        },
    });
}
</script>

<template>
    <form :id="id" class="flex flex-col gap-4" novalidate @submit.prevent="onSubmit">
        <slot />
        <Button type="submit" class="w-fit" :disabled="form.processing">
            {{ submitLabel }}
        </Button>
    </form>
</template>
