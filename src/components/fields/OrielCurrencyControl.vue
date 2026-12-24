<script setup lang="ts">
import { onMounted, useTemplateRef, watch } from "vue";
import * as currencyInput from "vue-currency-input";
import { Input } from "@/components/ui/input";

/**
 * The currency field's driven surface, and the only module that imports `vue-currency-input`.
 *
 * A separate component so the import can be lazy: `useCurrencyInput` is a composable that must run
 * synchronously in `setup()`, so it cannot sit behind an `await import()` as EasyMDE and Chart.js
 * do. Loading this component with `defineAsyncComponent` moves the laziness up one level: only a
 * page rendering a currency field fetches the library, and without the optional peer the field
 * falls back (see `OrielCurrency.vue`).
 *
 * It knows nothing about the wire: it speaks the library's numbers, and the adapter above owns
 * every protocol semantic, the decimal-string contract included.
 *
 * The element is the vendored `Input`, single-root, so the template ref's `$el` is the element
 * `useCurrencyInput` looks for. The ref is assigned by hand: handing the composable's `inputRef`
 * to the template leaves it holding the vendored component's public instance, whose `$el` the
 * library's `findInput()` does not resolve, and the library silently never attaches. So a separate
 * ref holds the component, and `onMounted` hands the composable the real `<input>`. It binds the
 * library's `formattedValue`, so Vue and the library render the same string and Vue's patch is a
 * no-op rather than a second write that would reset the caret.
 */
const props = defineProps<{
    /** The amount as a number, the library's vocabulary; null is empty. */
    modelValue: number | null;
    options: Record<string, unknown>;
    id?: string;
    disabled?: boolean;
    required?: boolean;
    invalid?: boolean;
    ariaLabel?: string;
    placeholder?: string;
}>();

const emit = defineEmits<{
    (e: "update:modelValue", value: number | null): void;
    (e: "blur"): void;
    // The library's own, on every value it sets; nothing here listens.
    (e: "change", value: number | null): void;
}>();

// `useCurrencyInput` reads `modelValue` off the instance's props and emits `update:modelValue`
// itself, so those two names are fixed.
const { inputRef, formattedValue, setOptions, setValue } = currencyInput.useCurrencyInput(
    props.options as unknown as Parameters<typeof currencyInput.useCurrencyInput>[0],
);

const control = useTemplateRef<{ $el?: HTMLElement } | HTMLInputElement | null>("control");

onMounted(() => {
    const root = control.value;
    const element = root instanceof HTMLElement ? root : root?.$el;

    inputRef.value = element instanceof HTMLInputElement
        ? element
        : element?.querySelector("input") ?? null;
});

// Currency, locale or precision can change under a reactive form, and the library re-formats in
// place.
watch(
    () => props.options,
    (options) => setOptions(options as unknown as Parameters<typeof currencyInput.useCurrencyInput>[0]),
    { deep: true },
);

// A value written from outside (a reset, a prefill, a reactive write) must be pushed in, because
// the library only listens to the element.
watch(
    () => props.modelValue,
    (value) => {
        if (value !== null && Number.isNaN(value)) {
            return;
        }

        setValue(value);
    },
);

</script>

<template>
    <Input
        :id="id"
        ref="control"
        :model-value="formattedValue ?? ''"
        :disabled="disabled"
        :placeholder="placeholder"
        :aria-label="ariaLabel"
        :aria-required="required || undefined"
        :aria-invalid="invalid ? true : undefined"
        inputmode="decimal"
        @blur="emit('blur')"
    />
</template>
