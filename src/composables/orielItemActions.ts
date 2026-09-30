import { inject, type Ref } from "vue";
import { toast } from "vue-sonner";
import { argumentsPayload, type OrielActionProps } from "@/composables/orielAction";
import { messageFor, orielErrorMessages } from "@/composables/orielErrors";
import { orielFormKey } from "@/composables/orielForm";
import type { ItemCollection } from "@/composables/orielItemCollection";
import { postFormSave } from "@/lib/formSave";
import { pushInlineBag } from "@/lib/inlineBag";

export const ITEM_KEY = "_oriel_item";

/**
 * Posts an item action to its own handler: `{ _oriel_item: {field, index, state}, _oriel_arguments }`,
 * then applies the JSON answer over the enclosing form, as a form's own non-navigating save does.
 * One request per field at a time. Shared by the repeater and the builder.
 */
export function useItemActions(options: {
    field: () => string;
    disabled: () => boolean;
    collection: Pick<ItemCollection<unknown>, "snapshot" | "committedRows">;
}): { fire: (props: OrielActionProps, processing: Ref<boolean>, position: number) => Promise<void> } {
    const parent = inject(orielFormKey, undefined);
    const failureMessages = orielErrorMessages();
    let inFlight = false;

    async function fire(props: OrielActionProps, processing: Ref<boolean>, position: number): Promise<void> {
        if (inFlight || options.disabled() || props.action === undefined) {
            return;
        }

        inFlight = true;
        processing.value = true;

        // The order the request leaves in, so a 422 keyed by an index reaches the item that held it.
        options.collection.snapshot();

        const field = options.field();
        const body = {
            [ITEM_KEY]: { field, index: position, state: options.collection.committedRows() },
            ...argumentsPayload(props.arguments),
        };

        try {
            const response = await postFormSave(props.action, props.method ?? "post", body);

            pushInlineBag(response.oriel);

            if (response.ok) {
                parent?.clearErrors(parent.errorKeysFor(field));

                for (const [name, value] of Object.entries(response.state ?? {})) {
                    parent?.setValue(name, value);
                }

                return;
            }

            if (response.errors !== undefined) {
                parent?.setErrors(response.errors);

                return;
            }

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
                failureMessages,
            );

            if (message !== undefined) {
                toast.warning(message);
            }
        } finally {
            inFlight = false;
            processing.value = false;
        }
    }

    return { fire };
}
