import { inject, type InjectionKey, type Ref, ref } from "vue";

/**
 * Whether the enclosing table is drawn stacked: `stackedOnMobile()` below the sm breakpoint. The
 * table provides it so the group header, the summary rows and the actions cell can follow without
 * a prop threaded through each, and a component mounted alone reads it as off.
 */
export const orielStackedKey: InjectionKey<Readonly<Ref<boolean>>> = Symbol("oriel-stacked");

export function useStacked(): Readonly<Ref<boolean>> {
    return inject(orielStackedKey, ref(false));
}
