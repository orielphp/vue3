import { ref, watch } from "vue";

/**
 * A search box seeded from the term the server last applied and resynced when it returns a new
 * one, except while the reader holds the box: typing navigates 400 ms after the last keystroke, so
 * the answer to an earlier term lands over a newer one still being typed.
 */
export function useSearchBox(applied: () => string | undefined) {
    const value = ref(applied() ?? "");
    const typing = ref(false);

    watch(applied, (next) => {
        if (!typing.value) {
            value.value = next ?? "";
        }
    });

    return { value, typing };
}
