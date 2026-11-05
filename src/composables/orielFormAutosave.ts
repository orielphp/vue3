import { ref } from "vue";
import { toast } from "vue-sonner";
import { messageFor, type orielErrorMessages } from "@/composables/orielErrors";
import { postFormSave } from "@/lib/formSave";
import { pushInlineBag } from "@/lib/inlineBag";
import { stringifyJson } from "@/lib/json";

/** The form's non-navigating save: coalesced sends, the server's verdict written back, and rollback. */
export function useOrielFormAutosave(
    props: { save?: { url: string; method?: string } },
    state: {
        form: { data(): unknown; errors: object; clearErrors: unknown; setError: unknown };
        fields: Record<string, unknown>;
        initialData: Record<string, unknown>;
        bodyFrom: (data: Record<string, unknown>) => Record<string, unknown>;
        fieldsIn: (body: Record<string, unknown>) => Record<string, unknown>;
        runBeforeSubmit: () => void;
        sendWhenArrived: (send: () => void) => void;
        saveTriggerFor: (name: string) => { onBlur: boolean } | undefined;
        failureMessages: ReturnType<typeof orielErrorMessages>;
    },
) {
    /**
     * The non-navigating save.
     *
     * Coalesced rather than guarded: an in-flight guard that drops the second call
     * is fine for a poll, where a skipped refresh costs nothing, but wrong here: a
     * reader who flips two toggles quickly would have the second dropped silently.
     * A call arriving mid-flight sets a flag and re-fires once, reading the body
     * from the form's state at send time so the re-fire carries the latest values.
     */
    const saving = ref(false);
    let savePending = false;

    /**
     * The values the server is known to hold, so a refused change can be put back.
     *
     * Seeded from `initialData` rather than `form.data()`: `initialData` is the
     * creation-time state, prefill included, which on an edit surface is already
     * the record itself.
     *
     * Advanced only when a save is accepted. A field revealed later by a reactive
     * round trip has no entry here until its first successful save, and
     * rollBack() skips what it does not know rather than guessing a value for it.
     */
    let committed: Record<string, unknown> = { ...state.initialData };

    function saveForm(): void {
        if (props.save === undefined) {
            return;
        }

        state.sendWhenArrived(saveNow);
    }

    function saveNow(): void {
        const target = props.save;

        if (target === undefined) {
            return;
        }

        if (saving.value) {
            savePending = true;

            return;
        }

        void sendSave(target);
    }

    async function sendSave(target: { url: string; method?: string }): Promise<void> {
        saving.value = true;

        // The same hook a submit runs: a repeater snapshots the order its rows are
        // in at the moment the request leaves, since the server keys a per-item
        // error by the index it received.
        state.runBeforeSubmit();

        const body = state.bodyFrom(state.form.data() as Record<string, unknown>);
        const sent = state.fieldsIn(body);

        try {
            const response = await postFormSave(target.url, target.method ?? "post", body);

            // The bag first, in every outcome: a refusal may carry its own
            // notification, and the server's word beats the client's generic one.
            pushInlineBag(response.oriel);

            if (response.ok) {
                committed = { ...committed, ...sent };

                // An accepted save is a fresh verdict on everything it carried, so those
                // errors are retired. Scoped to what was sent rather than clearing the
                // bag, since clearErrors() with no arguments clears all of it and
                // another field's failure is still true.
                const answered = Object.keys(sent).filter((key) => key in state.form.errors);

                if (answered.length > 0) {
                    (state.form.clearErrors as (...fields: string[]) => void)(...answered);
                }

                // What the server decided, written back over the named fields only.
                // Never the whole state: the reader may have typed into another field
                // while this was in flight, and re-asserting everything would discard
                // those keystrokes.
                for (const [name, value] of Object.entries(response.state ?? {})) {
                    state.fields[name] = value;
                }

                return;
            }

            // A 422 KEEPS the reader's input, because there is something for them to fix
            // and taking it away would take the correction away with it. Every other
            // failure means the change did not happen, so the screen must stop claiming
            // it did.
            if (response.errors !== undefined) {
                (state.form.setError as (errors: Record<string, string>) => unknown)(response.errors);

                return;
            }

            rollBack(sent);

            // `fatal` stays silent by design.
            const message = messageFor(
                {
                    kind: response.expired
                        ? "expired"
                        : response.throttled
                            ? "throttled"
                            : response.forbidden
                                ? "forbidden"
                                : "fatal",
                },
                state.failureMessages,
            );

            if (message !== undefined) {
                toast.warning(message);
            }
        } finally {
            saving.value = false;

            if (savePending) {
                savePending = false;
                saveNow();
            }
        }
    }

    /**
     * Puts back what the server still holds, for the fields a refused save carried.
     * A field whose current value no longer matches what was sent has been typed
     * into since the request left, and restoring it would discard those
     * keystrokes, so only the untouched ones go back.
     */
    function rollBack(sent: Record<string, unknown>): void {
        for (const [name, value] of Object.entries(sent)) {
            if (! (name in committed)) {
                continue;
            }

            if (stringifyJson(state.fields[name]) === stringifyJson(value)) {
                state.fields[name] = committed[name];
            }
        }
    }

    /**
     * What a save-triggering field's change means, the same shape onLiveChange
     * draws for `live()`: a bare `savesOnChange()` commits here, and
     * `savesOnChange(onBlur: true)` does not fire here at all, it fires from
     * validate(), called on blur.
     */
    function onSaveChange(name: string): void {
        const trigger = state.saveTriggerFor(name);

        if (trigger === undefined || trigger.onBlur) {
            return;
        }

        saveForm();
    }

    return { saving, saveForm, onSaveChange };
}
