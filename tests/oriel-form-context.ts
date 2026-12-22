import { reactive } from "vue";
import type { OrielFormContext } from "@/composables/orielForm";
import { orielFormKey } from "@/composables/orielForm";

/**
 * The one stand-in for the context a field reads from its OrielForm. `context` is typed as every
 * member the real interface declares, optional ones included (only `followUp`, a deliberate
 * absence on a form with nothing reactive, is left out), so a member added to OrielFormContext is
 * a type error here until the stub answers it, and a test never passes because a stub lacked
 * something a form has. The optional members record what they were called with.
 */
export type FullFormContext = Omit<Required<OrielFormContext>, "followUp">;

const answersFor = (name: string, key: string): boolean => key === name || key.startsWith(`${name}.`);

export function makeStubFormContext(initial: Record<string, unknown> = {}, overrides: Partial<OrielFormContext> = {}) {
    /** The field values, reactive, so a field's model follows a test's write. */
    const values = reactive<Record<string, unknown>>({ ...initial });
    /** The error bag as the server keys it, reactive. */
    const errors = reactive<Record<string, string>>({});
    const validated: string[] = [];
    const blurred: string[] = [];
    const liveChanges: string[] = [];
    const reevaluations: Array<string | undefined> = [];
    const actionCalls: Array<{ action: string; at?: { field: string; index?: number } }> = [];
    /** One entry per clearErrors() call. */
    const clearedKeys: string[][] = [];
    const paintedErrors: Array<Record<string, string>> = [];
    const beforeSubmit: Array<() => void> = [];
    /** Work in flight (an upload), as trackWork() counts it. */
    const working = { count: 0 };

    const context: FullFormContext = {
        value: (name) => values[name],
        setValue: (name, value) => {
            values[name] = value;
        },
        liveChanged: (name) => {
            liveChanges.push(name);
        },
        reevaluate: (name) => {
            reevaluations.push(name);
        },
        callAction: (action, at) => {
            actionCalls.push({ action, at });
        },
        callState: () => ({ state: { ...values } }),
        searchState: () => ({ state: { ...values } }),
        blurred: (name) => {
            blurred.push(name);
        },
        errorFor: (name) => errors[name],
        errorsFor: (name) =>
            Object.entries(errors)
                .filter(([key, message]) => answersFor(name, key) && message)
                .map(([, message]) => message),
        errorKeysFor: (name) =>
            Object.entries(errors)
                .filter(([key, message]) => answersFor(name, key) && message)
                .map(([key]) => key),
        clearErrors: (keys) => {
            clearedKeys.push([...keys]);

            for (const key of keys) {
                delete errors[key];
            }
        },
        setErrors: (bag) => {
            paintedErrors.push(bag);
            Object.assign(errors, bag);
        },
        validate: (name) => {
            validated.push(name);
        },
        validateOnly: (_patterns, outcome) => {
            outcome.onValid();
        },
        onBeforeSubmit: (callback) => {
            beforeSubmit.push(callback);

            return () => {
                beforeSubmit.splice(beforeSubmit.indexOf(callback), 1);
            };
        },
        trackWork: () => {
            working.count++;

            return () => {
                working.count--;
            };
        },
        ...overrides,
    };

    return { context, values, errors, validated, blurred, liveChanges, reevaluations, actionCalls, clearedKeys, paintedErrors, beforeSubmit, working };
}

/**
 * The same stand-in as one object, for a test that hands the form around and reads its recordings
 * off it: the context with `state` (the values), `errors`, the recorders, `submit()` (what a
 * submit's start does: run the registered before-submit callbacks) and `working` (the count of
 * work in flight).
 */
export function makeStubForm(initial: Record<string, unknown> = {}, overrides: Partial<OrielFormContext> = {}) {
    const { context, values, errors, validated, blurred, liveChanges, reevaluations, actionCalls, clearedKeys, paintedErrors, beforeSubmit, working } = makeStubFormContext(initial, overrides);
    const extras = {
        state: values,
        errors,
        validated,
        blurs: blurred,
        liveChanges,
        reevaluations,
        actionCalls,
        clearedKeys,
        paintedErrors,
        beforeSubmit,
        submit: () => beforeSubmit.forEach((callback) => callback()),
    };

    return Object.defineProperty(Object.assign(context, extras), "working", { get: () => working.count }) as FullFormContext & typeof extras & { readonly working: number };
}

export type StubFormContext = ReturnType<typeof makeStubForm>;

export function withForm(context: OrielFormContext, options: { attachTo?: HTMLElement } = {}) {
    return { ...options, global: { provide: { [orielFormKey as symbol]: context } } };
}
