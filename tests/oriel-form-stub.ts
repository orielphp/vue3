import { reactive } from "vue";

/**
 * A minimal reactive stand-in for the Inertia precognition form. It records
 * validate/submit/timeout calls and exposes reactive errors and processing
 * so OrielForm can be tested without an Inertia app or the network.
 */
export interface StubForm {
    errors: Record<string, string>;
    processing: boolean;
    validated: string[];
    submitted: unknown[];
    timeout?: number;
    method: string;
    url: string;
    // When set, the next submit takes the error path (Inertia fires onError, not
    // onSuccess), so a test can exercise the error-keeps-modal-open contract.
    failNextSubmit: boolean;
    clearErrors: (...fields: string[]) => void;
    // ADR-0048: OrielForm reshapes the submitted body on a REACTIVE form (a field
    // the schema no longer renders must stop submitting) and widens the form's key
    // set when a field is revealed. Both are real `useForm` members, so the stub
    // carries them rather than the component guarding against a stub's absence.
    transform: (callback: (data: Record<string, unknown>) => Record<string, unknown>) => void;
    defaults: (fields?: Record<string, unknown>) => void;
    data: () => Record<string, unknown>;
    // ADR-0068: a non-navigating save writes a 422 bag back through setError, and
    // reads the body it sends from data(). Both are real `useForm` members.
    setError: (errors: Record<string, string>) => void;
    validate: (name: string) => void;
    submit: (options?: unknown) => void;
    reset: (...fields: string[]) => void;
    setValidationTimeout: (ms: number) => void;
    [key: string]: unknown;
}

export function makeStubForm(method: string, url: string, data: Record<string, unknown>): StubForm {
    const initial = { ...data };
    const form = reactive({
        ...data,
        errors: {} as Record<string, string>,
        processing: false,
        validated: [] as string[],
        submitted: [] as unknown[],
        timeout: undefined as number | undefined,
        method,
        url,
        failNextSubmit: false,
        // Inertia's own signature: field names as varargs, and NO arguments means
        // clear the whole bag. Both halves are modelled, because the form context
        // guards on that second half.
        // The last callback handed to transform(), kept so a test can read the
        // body a submit would send (ADR-0102's no-double-carry check). Calling
        // it is the test's choice; the stub still applies nothing on its own.
        transformer: undefined as ((data: Record<string, unknown>) => Record<string, unknown>) | undefined,
        transform: (callback: (data: Record<string, unknown>) => Record<string, unknown>) => {
            form.transformer = callback;
        },
        defaults: () => {},
        // CURRENT state, not the creation-time snapshot. Inertia's own data() reads
        // live values, and this returned `{...data}` (the object captured at
        // construction) until ADR-0068 needed the body a save actually sends. A
        // stub that answers a stale value is a stub that cannot see the defect.
        data: () => {
            const current: Record<string, unknown> = {};

            for (const key of Object.keys(data)) {
                current[key] = form[key];
            }

            return current;
        },
        setError: (errors: Record<string, string>) => {
            Object.assign(form.errors, errors);
        },
        clearErrors: (...fields: string[]) => {
            for (const key of fields.length > 0 ? fields : Object.keys(form.errors)) {
                delete form.errors[key];
            }
        },
        validate: (name: string) => {
            form.validated.push(name);
        },
        submit: (options?: unknown) => {
            form.submitted.push(options ?? null);
            const callbacks = options as { onSuccess?: () => void; onError?: () => void } | undefined;

            if (form.failNextSubmit) {
                callbacks?.onError?.();

                return;
            }

            callbacks?.onSuccess?.();
        },
        reset: (...fields: string[]) => {
            const keys = fields.length > 0 ? fields : Object.keys(initial);

            for (const key of keys) {
                form[key] = initial[key];
            }
        },
        setValidationTimeout: (ms: number) => {
            form.timeout = ms;
        },
    }) as StubForm;

    return form;
}
