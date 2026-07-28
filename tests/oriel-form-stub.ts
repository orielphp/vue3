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
