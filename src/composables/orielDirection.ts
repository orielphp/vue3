import { useTextDirection } from "@vueuse/core";
import { ConfigProvider, injectConfigProviderContext } from "reka-ui";
import { computed, inject, reactive, type InjectionKey } from "vue";

/** Where reka sends dialogs, popovers, menus, selects and tooltips: `createOriel({ teleportTo })`. */
export const teleportToKey: InjectionKey<string | HTMLElement> = Symbol("oriel-teleport-to");

/**
 * The teleport target for the provider this component is about to render: the app's own option,
 * else an outer reka provider's, so a shell mounted inside one does not reset it to the body. A
 * nearer provider replaces the context wholesale rather than merging with it.
 */
export function useTeleportTarget() {
    const own = inject(teleportToKey, undefined);
    const outer = injectConfigProviderContext(null)?.teleportTo;

    return computed(() => own ?? outer?.value);
}

/**
 * The document's direction (`dir` on `<html>`, followed at run time) and the physical side each
 * inline edge is on. The vendored sidebar and sheet take `left` or `right`, so the shell asks here
 * instead of editing them; reka's menus place themselves by the `dir` it is given, not the page's.
 */
export function useInlineSides() {
    const direction = useTextDirection({ observe: true });
    const rtl = computed(() => direction.value === "rtl");

    return {
        dir: computed(() => (rtl.value ? "rtl" : "ltr")),
        start: computed(() => (rtl.value ? "right" : "left")),
        end: computed(() => (rtl.value ? "left" : "right")),
    } as const;
}

/** Whether the element, or the page, is marked right to left: for key handlers that mirror their arrows. */
export function isRtl(element?: Element | null): boolean {
    return (element ?? document.documentElement).closest("[dir]")?.getAttribute("dir") === "rtl";
}

/**
 * Gives the tree below the calling component reka's direction, unless a root above gave it
 * already. Reka's menus, popovers and selects place themselves by the `dir` they are given, and a
 * page drawn without the shell has no provider of its own. It runs the provider's own setup
 * rather than rendering it, because a rendered provider is a fragment that would take the tree's
 * root element (and its fallthrough attributes) away. Reka does not export the provide half.
 */
export function provideDirection(): void {
    if (injectConfigProviderContext(null) !== null) {
        return;
    }

    const { dir } = useInlineSides();
    const teleportTo = useTeleportTarget();

    (ConfigProvider as unknown as { setup(props: object): unknown }).setup(reactive({ dir, teleportTo }));
}
