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
    /**
     * The same fold as errorsFor(), answering with the bag KEYS instead of the
     * messages (ADR-0043 amendment). A repeater has to know which submitted
     * index produced a message before it can decide where the message goes, and
     * a message cannot say: two rows failing the same rule are two identical
     * strings. Required rather than optional, because a context that answered
     * nothing here would silently stop the deleted-row fallback from ever
     * firing, which is the failure mode this pair exists to close.
     */
    errorKeysFor(name: string): string[];
    /**
     * Drops the given keys from the error bag (ADR-0043 amendment 2). The one
     * caller is a repeater removing a row: that row's errors have no owner the
     * reader can see any more, and leaving them in the bag leaves every matcher
     * downstream free to be wrong about them. A stale key marked a wizard step
     * and a tab as erroring, and painted the field's own invalid treatment over
     * rows that had not failed.
     *
     * Required rather than optional for the same reason errorKeysFor() is: a
     * context that answered nothing here would leave the bag stale silently,
     * which is the failure this exists to close.
     */
    clearErrors(keys: readonly string[]): void;
    validate(name: string): void;
    /**
     * A SCOPED Precognition validate-only round trip (ADR-0041 P1), which is
     * what a wizard's step gate is made of. `patterns` are compared server side
     * against each RULE KEY by an anchored regex, so a step sends both `name`
     * and `name.*` for every field it owns; anything outside that list is not
     * merely ignored, its rule is never registered on the validator and never
     * runs.
     *
     * The three outcomes are separated deliberately (ADR-0041 S1). `onValid` is
     * a 204, `onInvalid` a 422 whose errors the client has already merged under
     * these patterns, and `onUnavailable` is everything else: the precognition
     * client's status map covers 401/403/404/409/422/423 only, so a 419, a 429,
     * or a dropped connection reaches neither of the first two and must not be
     * mistaken for "this step is invalid".
     */
    validateOnly(patterns: readonly string[], outcome: ScopedValidationOutcome): void;
    /**
     * Registers a callback the form runs immediately before a submit leaves
     * (ADR-0043 N2). A repeater uses it to snapshot the order its items are in
     * at that moment, which is the only moment that order is knowable: the
     * server keys a per-item error by the index it RECEIVED, and the reader is
     * free to reorder afterwards. Optional so a nested context that forwards
     * everything else does not have to invent one.
     */
    onBeforeSubmit?(callback: () => void): void;
}

export interface ScopedValidationOutcome {
    onValid: () => void;
    onInvalid: () => void;
    onUnavailable: () => void;
}

export const orielFormKey: InjectionKey<OrielFormContext> = Symbol("oriel-form");

/**
 * What a form hands a Wizard that is its ONLY child (ADR-0041 S1). A wizard in
 * that position owns the submit control, because the submit belongs on the last
 * step rather than under every step, and the modal inherits this without knowing
 * about wizards at all: a modal body is an OrielForm, so suppressing the form's
 * submit suppresses the modal's.
 *
 * A wizard that is one of several children gets nothing here and renders only
 * Back and Next, leaving the form's own submit where it was.
 */
export interface OrielWizardHost {
    /**
     * Whether THIS form's submit belongs to the wizard, which is true only when
     * the wizard is the form's whole body. A wizard sitting beside other content
     * reads false and draws Back and Next only, leaving the form's submit alone.
     */
    ownsSubmit: ComputedRef<boolean>;
    submitLabel: ComputedRef<string>;
    processing: ComputedRef<boolean>;
    submit: () => void;
}

export const orielWizardHostKey: InjectionKey<OrielWizardHost> = Symbol("oriel-wizard-host");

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
