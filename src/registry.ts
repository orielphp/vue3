import type { Component, InjectionKey, Ref } from "vue";
import OrielAction from "@/components/OrielAction.vue";
import OrielActionGroup from "@/components/OrielActionGroup.vue";
import OrielBadge from "@/components/OrielBadge.vue";
import OrielCheckbox from "@/components/OrielCheckbox.vue";
import OrielCheckboxList from "@/components/OrielCheckboxList.vue";
import OrielColorEntry from "@/components/OrielColorEntry.vue";
import OrielDatePicker from "@/components/OrielDatePicker.vue";
import OrielFieldset from "@/components/OrielFieldset.vue";
import OrielFlex from "@/components/OrielFlex.vue";
import OrielForm from "@/components/OrielForm.vue";
import OrielGrid from "@/components/OrielGrid.vue";
import OrielHeading from "@/components/OrielHeading.vue";
import OrielIconEntry from "@/components/OrielIconEntry.vue";
import OrielImageEntry from "@/components/OrielImageEntry.vue";
import OrielInfolist from "@/components/OrielInfolist.vue";
import OrielKeyValue from "@/components/OrielKeyValue.vue";
import OrielKeyValueEntry from "@/components/OrielKeyValueEntry.vue";
import OrielRadio from "@/components/OrielRadio.vue";
import OrielRepeatableEntry from "@/components/OrielRepeatableEntry.vue";
import OrielSection from "@/components/OrielSection.vue";
import OrielSelect from "@/components/OrielSelect.vue";
import OrielTabs from "@/components/OrielTabs.vue";
import OrielWizard from "@/components/OrielWizard.vue";
import OrielFileUpload from "@/components/OrielFileUpload.vue";
import OrielTagsInput from "@/components/OrielTagsInput.vue";
import OrielRegion from "@/components/OrielRegion";
import OrielStack from "@/components/OrielStack.vue";
import OrielTable from "@/components/OrielTable.vue";
import OrielText from "@/components/OrielText.vue";
import OrielTextarea from "@/components/OrielTextarea.vue";
import OrielTextEntry from "@/components/OrielTextEntry.vue";
import OrielTextInput from "@/components/OrielTextInput.vue";
import OrielToggle from "@/components/OrielToggle.vue";
import type { OrielNode } from "./protocol";

/**
 * Resolves a field type's initial value from its wire node. A field type may
 * declare one so OrielForm seeds the value when it walks the form subtree
 * (ADR-0011 D6); a host can register its own alongside a custom field.
 */
export type OrielFieldDefault = (node: OrielNode) => unknown;

/** A component paired with its optional field default resolver. */
export interface OrielRegistryEntry {
    component: Component;
    fieldDefault?: OrielFieldDefault;
}

/**
 * Exact-match lookup on the full type string per ADR-0002: no fallback,
 * no fuzzy resolution. Namespaced types (vendor:thing) are ordinary keys.
 */
export interface OrielRegistry {
    register(type: string, component: Component, fieldDefault?: OrielFieldDefault): void;
    resolve(type: string): Component | undefined;
    fieldDefault(type: string): OrielFieldDefault | undefined;
}

function isRegistryEntry(value: Component | OrielRegistryEntry): value is OrielRegistryEntry {
    return typeof value === "object" && value !== null && "component" in value;
}

export function createRegistry(components: Record<string, Component | OrielRegistryEntry> = {}): OrielRegistry {
    const componentsByType = new Map<string, Component>();
    const fieldDefaultsByType = new Map<string, OrielFieldDefault>();

    const registry: OrielRegistry = {
        register(type, component, fieldDefault) {
            componentsByType.set(type, component);

            if (fieldDefault) {
                fieldDefaultsByType.set(type, fieldDefault);
            } else {
                fieldDefaultsByType.delete(type);
            }
        },
        resolve(type) {
            return componentsByType.get(type);
        },
        fieldDefault(type) {
            return fieldDefaultsByType.get(type);
        },
    };

    for (const [type, entry] of Object.entries(components)) {
        if (isRegistryEntry(entry)) {
            registry.register(type, entry.component, entry.fieldDefault);
        } else {
            registry.register(type, entry);
        }
    }

    return registry;
}

/**
 * A registry pre-registered with the core components; the argument registers or
 * overrides on top. The field types carry their default-value resolvers, which
 * OrielForm consults to seed initial state (ADR-0011 D6).
 */
export function createDefaultRegistry(components: Record<string, Component | OrielRegistryEntry> = {}): OrielRegistry {
    return createRegistry({
        stack: OrielStack,
        // ADR-0039: a placeholder, not a container. It renders the nodes the
        // page's `regions` prop holds under its name, through the same node
        // renderer as any other child.
        region: OrielRegion,
        grid: OrielGrid,
        section: OrielSection,
        fieldset: OrielFieldset,
        tabs: OrielTabs,
        wizard: OrielWizard,
        flex: OrielFlex,
        heading: OrielHeading,
        text: OrielText,
        badge: OrielBadge,
        "form": OrielForm,
        "table": OrielTable,
        // ADR-0036: an infolist entry is a column outside a table, none of
        // which seed a form default (they are read-only).
        "infolist": OrielInfolist,
        "text-entry": OrielTextEntry,
        "icon-entry": OrielIconEntry,
        "image-entry": OrielImageEntry,
        "color-entry": OrielColorEntry,
        "key-value-entry": OrielKeyValueEntry,
        "repeatable-entry": OrielRepeatableEntry,
        "text-input": { component: OrielTextInput, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
        "textarea": { component: OrielTextarea, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
        // A multiple() select is array state (ADR-0031 D4 per the ADR-0027
        // contract): it seeds [] when the wire carries no default.
        "select": {
            component: OrielSelect,
            fieldDefault: (node) =>
                node.props?.multiple === true
                    ? ((node.props?.default as Array<string | number> | undefined) ?? [])
                    : ((node.props?.default as string | number | undefined) ?? ""),
        },
        "checkbox": { component: OrielCheckbox, fieldDefault: (node) => (node.props?.default as boolean | undefined) ?? false },
        "toggle": { component: OrielToggle, fieldDefault: (node) => (node.props?.default as boolean | undefined) ?? false },
        "date-picker": { component: OrielDatePicker, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
        "radio": { component: OrielRadio, fieldDefault: (node) => (node.props?.default as string | number | boolean | undefined) ?? "" },
        "checkbox-list": { component: OrielCheckboxList, fieldDefault: (node) => (node.props?.default as Array<string | number | boolean> | undefined) ?? [] },
        // ADR-0042: the value is a token string, or an array of them under
        // multiple(). The empty shape follows the flag, which is the ADR-0027 D1
        // compound contract with one wrinkle: this is the first field whose
        // EMPTY shape depends on another prop rather than on its type alone.
        "file-upload": {
            component: OrielFileUpload,
            fieldDefault: (node) =>
                (node.props?.default as string | string[] | undefined) ?? (node.props?.multiple === true ? [] : ""),
        },
        "tags-input": { component: OrielTagsInput, fieldDefault: (node) => (node.props?.default as string[] | undefined) ?? [] },
        "key-value": { component: OrielKeyValue, fieldDefault: (node) => (node.props?.default as Record<string, string> | undefined) ?? {} },
        "action": OrielAction,
        "action-group": OrielActionGroup,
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
