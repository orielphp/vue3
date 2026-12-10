import { useTextDirection } from "@vueuse/core";
import { computed } from "vue";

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
