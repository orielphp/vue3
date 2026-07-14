import type { Component, InjectionKey, Ref } from "vue";
import OrielAction from "./components/OrielAction.vue";
import OrielBadge from "./components/OrielBadge.vue";
import OrielCard from "./components/OrielCard.vue";
import OrielCheckbox from "./components/OrielCheckbox.vue";
import OrielForm from "./components/OrielForm.vue";
import OrielHeading from "./components/OrielHeading.vue";
import OrielSelect from "./components/OrielSelect.vue";
import OrielStack from "./components/OrielStack.vue";
import OrielText from "./components/OrielText.vue";
import OrielTextarea from "./components/OrielTextarea.vue";
import OrielTextInput from "./components/OrielTextInput.vue";
import OrielToggle from "./components/OrielToggle.vue";

/**
 * Exact-match lookup on the full type string per ADR-0002: no fallback,
 * no fuzzy resolution. Namespaced types (vendor:thing) are ordinary keys.
 */
export interface OrielRegistry {
    register(type: string, component: Component): void;
    resolve(type: string): Component | undefined;
}

export function createRegistry(components: Record<string, Component> = {}): OrielRegistry {
    const entries = new Map(Object.entries(components));

    return {
        register(type, component) {
            entries.set(type, component);
        },
        resolve(type) {
            return entries.get(type);
        },
    };
}

/** A registry pre-registered with the five core components; the argument registers or overrides on top. */
export function createDefaultRegistry(components: Record<string, Component> = {}): OrielRegistry {
    return createRegistry({
        stack: OrielStack,
        card: OrielCard,
        heading: OrielHeading,
        text: OrielText,
        badge: OrielBadge,
        "form": OrielForm,
        "text-input": OrielTextInput,
        "textarea": OrielTextarea,
        "checkbox": OrielCheckbox,
        "toggle": OrielToggle,
        "select": OrielSelect,
        "action": OrielAction,
        ...components,
    });
}

/** Provided as a ref so a swapped registry prop re-renders the tree. */
export const registryKey: InjectionKey<Ref<OrielRegistry>> = Symbol("oriel-registry");

let sharedDefault: OrielRegistry | undefined;

/** Lazily created shared default used when no registry is provided or injected. */
export function defaultRegistry(): OrielRegistry {
    return (sharedDefault ??= createDefaultRegistry());
}
