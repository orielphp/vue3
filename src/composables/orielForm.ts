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
    validate(name: string): void;
}

export const orielFormKey: InjectionKey<OrielFormContext> = Symbol("oriel-form");

export interface OrielField<T> {
    model: WritableComputedRef<T>;
    error: ComputedRef<string | undefined>;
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

    function validate(): void {
        const key = name();

        if (context && key !== undefined) {
            context.validate(key);
        }
    }

    return { model, error, validate, bound };
}
