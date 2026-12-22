import type { ComputedRef, InjectionKey, Ref, WritableComputedRef } from "vue";
import { computed, inject, ref } from "vue";
import type { OrielFollowUpVisit } from "@/composables/orielDeferred";

/**
 * The narrow contract a field adapter needs from its enclosing OrielForm: read and write one
 * field's value, read its error, trigger live validation. Adapters depend only on this, never the
 * Inertia form, so they render standalone and test against a plain stub.
 */
export interface OrielFormContext {
    value(name: string): unknown;
    setValue(name: string, value: unknown): void;
    /**
     * A live() field's change, by the field's own name. `setValue` is not enough inside a
     * collection: a repeater's child writes into its row and the collection commits the whole
     * array, so only the array's name would reach the form. The nested context forwards this with
     * the child's absolute name, which the form's live modifiers are keyed by.
     */
    liveChanged?(name: string): void;
    /**
     * A round trip naming `name` as the field that changed, or naming none. With none, no field's
     * change caused it, so no afterStateUpdated hook runs: an item collection asks for it after a
     * removal, which changes what every remaining row's siblings hold (ADR-0158). Optional so a
     * forwarding context need not invent one.
     */
    reevaluate?(name?: string): void;
    /**
     * A click on an action whose closure writes this form's state: the form's re-evaluation naming
     * the action, the field whose own slot holds it, and for an item action the item it was
     * clicked in. Optional so a forwarding context need not invent one. The nested context an item collection
     * hands its children forwards neither this nor `callState`, `reevaluate` or `liveChanged`,
     * which is harmless only while nesting is refused (ADR-0043).
     */
    callAction?(action: string, at?: { field: string; index?: number }): void;
    /**
     * The body a call on the page's call route carries for an action marked `postsState`: the
     * form's state and name as its round trip posts them, and the field and item an item action was
     * clicked in (core ADR-0172). Optional, so a forwarding context need not invent one.
     */
    callState?(item?: { field: string; index: number }): Record<string, unknown>;
    /**
     * The form state an item's options search posts, so its closure reads the row. A collection
     * forwards it, so a field in an item reaches the form's.
     */
    searchState?(): Record<string, unknown>;
    /**
     * The field was left, by its own name. Two features want the blur and each has its own rule:
     * `live()` asks Precognition to validate, and `savesOnChange(onBlur: true)` commits the form.
     * The adapter reports the blur and the form decides what it means, as for the change event in
     * collectLiveModifiers. Optional so a forwarding nested context need not invent one; the item
     * collection forwards it.
     */
    blurred?(name: string): void;
    errorFor(name: string): string | undefined;
    /**
     * Every error under a field: its own key plus any dotted child keys (`tags.1`,
     * `settings.apiKey`) Laravel emits for an array or object field. A scalar field has only its
     * own key; a compound field aggregates children under itself.
     */
    errorsFor(name: string): string[];
    /**
     * The same fold as errorsFor(), answering with bag keys instead of messages: a repeater must
     * know which submitted index produced a message before deciding where it goes, and two rows
     * failing one rule give identical strings. Required, because a context answering nothing here
     * would silently disable the deleted-row fallback.
     */
    errorKeysFor(name: string): string[];
    /**
     * Drops the given keys from the error bag. The caller is a repeater removing a row: that
     * row's errors have no visible owner any more, and left in the bag they would mark a wizard
     * step or tab as erroring and paint the field invalid over rows that did not fail. Required,
     * since a context answering nothing would leave the bag stale silently.
     */
    clearErrors(keys: readonly string[]): void;
    /**
     * Paints a validation bag onto the form, keyed as the server keyed it. A non-navigating write
     * that is not the form's own save (an item action) answers 422 through here. Required, since
     * a context answering nothing would drop the verdict silently.
     */
    setErrors(errors: Record<string, string>): void;
    validate(name: string): void;
    /**
     * A scoped Precognition validate-only round trip, what a wizard's step gate is made of.
     * `patterns` are compared server side against each rule key by an anchored regex, so a step
     * sends `name` and `name.*` for every field it owns; a rule outside the list is never
     * registered and never runs.
     *
     * Three outcomes, kept apart: `onValid` is a 204, `onInvalid` a 422 whose errors are already
     * merged under these patterns, and `onUnavailable` everything else. The precognition client's
     * status map covers only 401, 403, 404, 409, 422 and 423, so a 419, a 429 or a dropped
     * connection must not read as "this step is invalid".
     */
    validateOnly(patterns: readonly string[], outcome: ScopedValidationOutcome): void;
    /**
     * Registers a callback the form runs right before a submit leaves. A repeater snapshots its
     * item order here, the only moment it is knowable: the server keys a per-item error by the
     * index it received, and the reader may reorder afterwards. Optional so a forwarding nested
     * context need not invent one. Returns the call that drops the callback again, which a field
     * makes when it unmounts inside a living form.
     */
    onBeforeSubmit?(callback: () => void): (() => void) | void;
    /**
     * Tells the form that work it cannot see is in flight, and returns the call that says it has
     * settled. A file upload is the first: the submit waits for it, as it waits for a round trip,
     * because a submit that left first would carry the token a file is about to replace. Optional
     * so a context with nothing to wait on need not invent one; the item collection forwards it.
     */
    trackWork?(): () => void;
    /**
     * How a withheld container inside this form asks for its content: the form's own reactive
     * re-evaluation, so it is built against the reader's entries. Absent on a form with nothing
     * reactive, whose content the scope reload builds identically, and on nested contexts.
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
 * What a form hands a Wizard that is its only child. Such a wizard owns the submit, which belongs
 * on the last step rather than under every step; a modal inherits this unaware, since a modal body
 * is an OrielForm. A wizard among several children gets nothing and renders only Back and Next.
 */
export interface OrielWizardHost {
    /**
     * Whether this form's submit belongs to the wizard: true only when the wizard is the form's
     * whole body.
     */
    ownsSubmit: ComputedRef<boolean>;
    submitLabel: ComputedRef<string>;
    processing: ComputedRef<boolean>;
}

export const orielWizardHostKey: InjectionKey<OrielWizardHost> = Symbol("oriel-wizard-host");

/**
 * What a form hands a descendant that triggers its non-navigating save; today an action carrying
 * `savesForm`. Its own injection key rather than part of OrielFormContext, because an action has
 * no name, value or error and must not get the field contract, as OrielWizardHost is separate for
 * the submit.
 */
export interface OrielFormSave {
    /** Commits the form's current state; safe while one is already in flight. */
    save: () => void;
    /** True while a save is in flight, so a trigger can disable itself. */
    saving: ComputedRef<boolean>;
}

export const orielFormSaveKey: InjectionKey<OrielFormSave> = Symbol("oriel-form-save");

/**
 * What a form hands a second submit drawn in its footer, as in v5: the form's own submit, with
 * that press's body members merged last and its keep-open choice, so it posts to the same
 * handler through the same validation and differs only in what it says it is.
 */
export interface OrielFormSubmit {
    /** Ignored while a submit is already on its way, as a second press of the form's own is. */
    submit: (extras: Record<string, unknown>, keepOpen: boolean) => void;
    busy: ComputedRef<boolean>;
}

export const orielFormSubmitKey: InjectionKey<OrielFormSubmit> = Symbol("oriel-form-submit");

export interface OrielField<T> {
    model: WritableComputedRef<T>;
    /** Reports that the control was left, for the form to interpret. */
    blurred: () => void;
    error: ComputedRef<string | undefined>;
    /**
     * The field's own error plus any aggregated dotted child errors. Compound adapters (tags,
     * key-value, checkbox list) render this so a child-key failure surfaces under the field;
     * scalar adapters use `error`.
     */
    errors: ComputedRef<string[]>;
    validate: () => void;
    bound: ComputedRef<boolean>;
}

export interface OrielFieldOptions {
    /**
     * Whether this field owns the state of a whole subtree rather than a value of its own (a
     * repeater, a builder). Such a field writes its whole array on every structural change and
     * every edit inside an item, bookkeeping for verdicts its items own, so those writes retire
     * nothing: the field inside the item retires the item's key, and an array-level verdict (at
     * most six items) stands until the next request answers it.
     */
    ownsSubtreeState?: boolean;
}

/**
 * Binds a field adapter to its enclosing OrielForm when there is one, falling back to isolated
 * local state. `name` is a getter so the binding tracks a changing wire name.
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
 * Drops every error key the field at `name` answers for, because the value those keys judged has
 * just changed: a verdict whose evidence changed is retired, not merely hidden, so a corrected
 * field never re-paints invalid during the next round trip.
 *
 * Retirement covers the field's own name and its dotted descendants, as errorKeysFor() folds them:
 * a compound failure arrives keyed `sources.1`, and deleting only the exact key would leave the
 * field painted invalid. It stops there: editing one row never answers another row's verdict, nor
 * the array's.
 *
 * A key may come straight back from a live() round trip or the server's response; both are fresh
 * verdicts on the new value.
 */
function retireVerdict(context: OrielFormContext, name: string): void {
    const stale = context.errorKeysFor(name);

    if (stale.length > 0) {
        context.clearErrors(stale);
    }
}
