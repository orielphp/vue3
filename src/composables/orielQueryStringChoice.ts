import { type Ref, ref, watch } from "vue";

/**
 * A choice among declared ids (a tab, a wizard step) that, under a query string key, the address
 * reproduces. The address is read only for a declared id, so a stale or hand edited parameter
 * falls back. It is written with replaceState, not a visit: choosing is not a navigation and must
 * not push a history entry, and the entry keeps the state Inertia stored in it (its page,
 * remembered state and scroll regions), which Back reads.
 */
export function useQueryStringChoice(key: () => string | undefined, ids: () => readonly string[], fallback: () => string): Ref<string> {
    function fromUrl(): string | undefined {
        const name = key();

        if (name === undefined || typeof window === "undefined") {
            return undefined;
        }

        const value = new URL(window.location.href).searchParams.get(name);

        return value !== null && ids().includes(value) ? value : undefined;
    }

    const active = ref(fromUrl() ?? fallback());

    watch(active, (value) => {
        const name = key();

        if (name === undefined || typeof window === "undefined") {
            return;
        }

        const url = new URL(window.location.href);
        url.searchParams.set(name, value);
        window.history.replaceState(window.history.state, "", url.toString());
    });

    return active;
}
