<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from "vue";
import { useCurrencyInput } from "vue-currency-input";
import { Input } from "@/components/ui/input";

/**
 * The driven surface of the ADR-0076 currency field, and the ONLY module in
 * this package that imports `vue-currency-input`.
 *
 * IT IS A SEPARATE COMPONENT SO THE IMPORT CAN BE LAZY. `useCurrencyInput` is a
 * composable rather than a class, so it must run synchronously inside `setup()`
 * and cannot be reached through an `await import()` the way EasyMDE (ADR-0056)
 * and Chart.js (ADR-0059) are. Splitting the control out and loading it with
 * `defineAsyncComponent` moves the laziness up one level and gets the same
 * bound: the chunk, and therefore the library, is fetched only by a page that
 * actually renders a currency field, and a consumer who never installs the
 * optional peer dependency simply falls back (see `OrielCurrency.vue`).
 *
 * IT KNOWS NOTHING ABOUT THE WIRE. It speaks numbers, which is the library's
 * own vocabulary, and the adapter above owns every protocol semantic including
 * the decimal-string value contract. That is the ADR-0056 interlock discipline:
 * the library is reduced to a driven surface behind an enumerated interface.
 *
 * THE ELEMENT IS THE VENDORED `Input`, not a hand-rolled `<input>` — rule 2 has
 * a component for this and the exception was granted for the caret arithmetic,
 * not for the markup. `Input` is single-root, so the template ref's `$el` is the
 * element `useCurrencyInput` looks for.
 *
 * THE REF IS ASSIGNED BY HAND, and that is not a style choice. Handing the
 * composable's own `inputRef` straight to the template — by name or as a bound
 * value — leaves it holding the vendored component's public instance, whose
 * `$el` the library's `findInput()` did not resolve, and the failure is SILENT:
 * the control renders, the field works, and the library is simply never
 * attached. It was caught by typing letters into it in a browser test and
 * watching them survive, which no presence assertion would have shown. So a
 * separate template ref holds the component, and `onMounted` hands the composable
 * the real `<input>`. It is bound to the library's own
 * `formattedValue` so Vue and the library render the same string and never
 * contest the element: the library writes `el.value`, `formattedValue` mirrors
 * exactly what it wrote, and Vue's own patch is then a no-op rather than a
 * second write that would reset the caret.
 */
const props = defineProps<{
    /** The amount as a number, the library's vocabulary. Null is empty. */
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
}>();

// `useCurrencyInput` reads `modelValue` off the current instance's props and
// emits `update:modelValue` itself, which is why those two names are fixed
// above rather than chosen.
const { inputRef, formattedValue, setOptions, setValue } = useCurrencyInput(
    props.options as unknown as Parameters<typeof useCurrencyInput>[0],
);

const control = useTemplateRef<{ $el?: HTMLElement } | HTMLInputElement | null>("control");

onMounted(() => {
    const root = control.value;
    const element = root instanceof HTMLElement ? root : root?.$el;

    inputRef.value = element instanceof HTMLInputElement
        ? element
        : element?.querySelector("input") ?? null;
});

// The currency, locale or precision can change under a reactive form, and the
// library re-formats in place rather than being torn down and rebuilt.
watch(
    () => props.options,
    (options) => setOptions(options as unknown as Parameters<typeof useCurrencyInput>[0]),
    { deep: true },
);

// A value written from OUTSIDE the control — a reset, a prefill, a reactive
// write — has to be pushed in, because the library only listens to the element.
watch(
    () => props.modelValue,
    (value) => {
        if (value !== null && Number.isNaN(value)) {
            return;
        }

        setValue(value);
    },
);

onBeforeUnmount(() => setValue(null));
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
