import type { ComputedRef, InjectionKey, Ref, WritableComputedRef } from "vue";
import { computed, inject, ref } from "vue";

/**
 * The narrow contract a field adapter needs from its enclosing OrielForm:
 * read and write one field's value, read its error, and trigger live
 * validation. Field adapters depend only on this, never on the Inertia form
 * directly, so they render standalone (no form ancestor) and are simple to
 * test against a plain stub.
 */
export interface OrielFormContext {
    value(name: string): unknown;
    setValue(name: string, value: unknown): void;
    errorFor(name: string): string | undefined;
    /**
     * Every error under a field: its own key plus any dotted child keys
     * (`tags.1`, `settings.apiKey`) Laravel emits for an array or object field
     * (ADR-0027 D2). A scalar field has only its own key, so this matches
     * errorFor() wrapped in an array; a compound field aggregates the children
     * under the one field.
     */
    errorsFor(name: string): string[];
    validate(name: string): void;
}

export const orielFormKey: InjectionKey<OrielFormContext> = Symbol("oriel-form");

export interface OrielField<T> {
    model: WritableComputedRef<T>;
    error: ComputedRef<string | undefined>;
    /**
     * The field's own error plus any aggregated dotted child errors (ADR-0027
     * D2). Compound field adapters (tags, key-value, checkbox list) render this
     * so a child-key failure surfaces under the field; scalar adapters use
     * `error`.
     */
    errors: ComputedRef<string[]>;
    validate: () => void;
    bound: ComputedRef<boolean>;
}

/**
 * Binds a field adapter to its enclosing OrielForm when there is one, and
 * falls back to isolated local state when there is not. `name` is a getter
 * so the binding tracks a changing wire name.
 */
export function useOrielField<T>(name: () => string | undefined, fallback: T): OrielField<T> {
    const context = inject(orielFormKey, undefined);
    const standalone = ref(fallback) as Ref<T>;

    const bound = computed(() => context !== undefined && name() !== undefined);

    const model = computed<T>({
        get() {
            const key = name();

            return context && key !== undefined ? (context.value(key) as T) : standalone.value;
        },
        set(value) {
            const key = name();

            if (context && key !== undefined) {
                context.setValue(key, value);

                return;
            }

            standalone.value = value;
        },
    });

    const error = computed(() => {
        const key = name();

        return context && key !== undefined ? context.errorFor(key) : undefined;
    });

    const errors = computed<string[]>(() => {
        const key = name();

        return context && key !== undefined ? context.errorsFor(key) : [];
    });

    function validate(): void {
        const key = name();

        if (context && key !== undefined) {
            context.validate(key);
        }
    }

    return { model, error, errors, validate, bound };
}
