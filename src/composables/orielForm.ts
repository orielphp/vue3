import type { ComputedRef, InjectionKey, Ref, WritableComputedRef } from "vue";
import { computed, inject, ref } from "vue";
import type { OrielFollowUpVisit } from "@/composables/orielDeferred";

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
    /**
     * A live() field's change, by the field's OWN name (ADR-0053 D4).
     *
     * It exists because `setValue` is not enough for a field nested inside a
     * collection: a repeater's child writes into its row and the collection then
     * commits the whole ARRAY, so the only name that ever reached the form was the
     * array's, and a live() field inside an item did no round trip at all. The
     * nested context forwards this with the child's absolute name, which is the name
     * the form's own live modifiers are keyed by.
     */
    liveChanged?(name: string): void;
    /**
     * The field was LEFT, by its own name (ADR-0068 D4).
     *
     * It exists because two different features want the blur event and each has
     * its own rule about it: `live()` asks Precognition to validate, and
     * `savesOnChange(onBlur: true)` commits the form. Before this, six adapter
     * templates each carried `@blur="live && validate()"`, which put half of one
     * feature's rule in six places and left the other feature no way in at all.
     * The adapter now just reports that a blur happened and the FORM decides what
     * it means, which is the same division collectLiveModifiers already drew for
     * the change event.
     *
     * Optional so a nested context that forwards everything else need not invent
     * one, though the item collection does forward it.
     */
    blurred?(name: string): void;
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
    /**
     * How a withheld container inside this form asks for its content
     * (ADR-0103): the form's own reactive re-evaluation, so what arrives is
     * built against the reader's entries rather than the form's defaults.
     * Absent on a form with nothing reactive, whose content the plain scope
     * reload builds identically, and on every nested context.
     */
    followUp?: OrielFollowUpVisit;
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

/**
 * What a form hands a descendant that TRIGGERS its non-navigating save
 * (ADR-0068 D4). Today the one consumer is an action carrying `savesForm`.
 *
 * It is its own injection key rather than a member of OrielFormContext because
 * the consumer is not a field: an action has no name, no value and no error, so
 * giving it the field contract would hand it eight members it must not use. The
 * pairing is the same one OrielWizardHost already draws for the submit.
 */
export interface OrielFormSave {
    /** Commits the form's current state. Safe to call while one is already in flight. */
    save: () => void;
    /** True while a save is in flight, so a trigger can disable itself. */
    saving: ComputedRef<boolean>;
}

export const orielFormSaveKey: InjectionKey<OrielFormSave> = Symbol("oriel-form-save");

export interface OrielField<T> {
    model: WritableComputedRef<T>;
    /** Reports that the control was left, for the form to interpret (ADR-0068). */
    blurred: () => void;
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

export interface OrielFieldOptions {
    /**
     * Whether this field owns the state of a whole SUBTREE rather than a value of
     * its own (a repeater, a builder). Such a field writes its entire array on
     * every structural change and on every edit inside any of its items, and
     * those writes are bookkeeping for verdicts its ITEMS own, not evidence about
     * a verdict of its own. So they retire nothing: the field inside the item
     * retires the item's key when the reader edits it, and the array-level
     * verdict (`items` must have at most six) survives until the next request
     * answers it, because the whole array is its evidence.
     */
    ownsSubtreeState?: boolean;
}

/**
 * Binds a field adapter to its enclosing OrielForm when there is one, and
 * falls back to isolated local state when there is not. `name` is a getter
 * so the binding tracks a changing wire name.
 */
export function useOrielField<T>(
    name: () => string | undefined,
    fallback: T,
    options: OrielFieldOptions = {},
): OrielField<T> {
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
                if (options.ownsSubtreeState !== true) {
                    retireVerdict(context, key);
                }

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

    function blurred(): void {
        const key = name();

        if (context && key !== undefined) {
            context.blurred?.(key);
        }
    }

    return { model, error, errors, validate, blurred, bound };
}

/**
 * Drops every error key the field at `name` answers for, because the value those
 * keys were a verdict about has just changed (ADR-0043 amendment 4).
 *
 * This is the symmetric rule to drop-keys-on-removal: a verdict whose evidence
 * changed has no standing, so it is RETIRED rather than merely hidden. The
 * distinction is the whole of the defect this closes. The mechanism it replaces
 * suppressed the display over a bag that still held the keys, and the
 * suppression was reset when the next request LEFT while the bag was only
 * cleared when it LANDED, so a corrected field re-painted its invalid treatment
 * for the duration of the round trip.
 *
 * Retirement is bounded at the field's own name and includes its dotted
 * descendants, which is what errorKeysFor() already folds. Per-key alone would
 * not be enough: a compound field's failure arrives keyed `sources.1`
 * (ADR-0027 D2), errorsFor() folds that under `sources`, and deleting only the
 * exact key would leave the child alive and the field still painted invalid,
 * which is the same defect by another route. It stops there: editing one row
 * never answers another row's verdict, nor the array's own.
 *
 * A key may come straight back. A live() field's Precognition round trip or the
 * server's own response can re-add it, and both are FRESH verdicts on the new
 * value, which is correct and is not a flash: nothing stale remains to reappear.
 */
function retireVerdict(context: OrielFormContext, name: string): void {
    const stale = context.errorKeysFor(name);

    if (stale.length > 0) {
        context.clearErrors(stale);
    }
}
