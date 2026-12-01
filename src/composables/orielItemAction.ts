import type { InjectionKey, Ref } from "vue";
import type { OrielActionProps } from "@/composables/orielAction";

/**
 * What a repeater or builder item hands the actions drawn in it. An action inside an item never
 * navigates: its click is a non-navigating write carrying the field's rows and the item's
 * position, so OrielAction diverts a non-GET fire here instead of to `router.visit`.
 */
export interface OrielItemActionContext {
    fire: (props: OrielActionProps, processing: Ref<boolean>, onHalted?: () => void) => void;
}

export const orielItemActionKey: InjectionKey<OrielItemActionContext> = Symbol("oriel-item-action");
