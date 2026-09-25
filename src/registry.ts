import type { Component, InjectionKey, Ref } from "vue";
import OrielAction from "@/components/OrielAction.vue";
import OrielActionGroup from "@/components/OrielActionGroup.vue";
import OrielBadge from "@/components/OrielBadge.vue";
import OrielChart from "@/components/OrielChart.vue";
import OrielCheckbox from "@/components/OrielCheckbox.vue";
import OrielCheckboxList from "@/components/OrielCheckboxList.vue";
import OrielCodeEntry from "@/components/OrielCodeEntry.vue";
import OrielColorEntry from "@/components/OrielColorEntry.vue";
import OrielColorPicker from "@/components/OrielColorPicker.vue";
import OrielCurrency from "@/components/OrielCurrency.vue";
import OrielDatePicker from "@/components/OrielDatePicker.vue";
import OrielDateTimePicker from "@/components/OrielDateTimePicker.vue";
import OrielHidden from "@/components/OrielHidden.vue";
import OrielTimePicker from "@/components/OrielTimePicker.vue";
import OrielFieldset from "@/components/OrielFieldset.vue";
import OrielFlex from "@/components/OrielFlex.vue";
import OrielForm from "@/components/OrielForm.vue";
import OrielGrid from "@/components/OrielGrid.vue";
import OrielHeading from "@/components/OrielHeading.vue";
import OrielIconEntry from "@/components/OrielIconEntry.vue";
import OrielImageEntry from "@/components/OrielImageEntry.vue";
import OrielInfolist from "@/components/OrielInfolist.vue";
import OrielKeyValue from "@/components/OrielKeyValue.vue";
import OrielRecordNavigation from "@/components/OrielRecordNavigation.vue";
import OrielRepeater from "@/components/OrielRepeater.vue";
import OrielRepeaterItem from "@/components/OrielRepeaterItem.vue";
import OrielKeyValueEntry from "@/components/OrielKeyValueEntry.vue";
import OrielPhone from "@/components/OrielPhone.vue";
import OrielRadio from "@/components/OrielRadio.vue";
import OrielToggleButtons from "@/components/OrielToggleButtons.vue";
import OrielRepeatableEntry from "@/components/OrielRepeatableEntry.vue";
import OrielCallout from "@/components/OrielCallout.vue";
import OrielEmptyState from "@/components/OrielEmptyState.vue";
import OrielIcon from "@/components/OrielIcon.vue";
import OrielImage from "@/components/OrielImage.vue";
import OrielUnorderedList from "@/components/OrielUnorderedList.vue";
import OrielSection from "@/components/OrielSection.vue";
import OrielSelect from "@/components/OrielSelect.vue";
import OrielTabs from "@/components/OrielTabs.vue";
import OrielWizard from "@/components/OrielWizard.vue";
import OrielFileUpload from "@/components/OrielFileUpload.vue";
import OrielTagsInput from "@/components/OrielTagsInput.vue";
import OrielRegion from "@/components/OrielRegion";
import OrielStack from "@/components/OrielStack.vue";
import OrielStat from "@/components/OrielStat.vue";
import OrielTable from "@/components/OrielTable.vue";
import OrielText from "@/components/OrielText.vue";
import OrielMarkdownEditor from "@/components/OrielMarkdownEditor.vue";
import OrielSlider from "@/components/OrielSlider.vue";
import { sliderSeed, type SliderConfig } from "@/lib/slider";
import OrielRichEditor from "@/components/OrielRichEditor.vue";
import OrielTextarea from "@/components/OrielTextarea.vue";
import OrielTextEntry from "@/components/OrielTextEntry.vue";
import OrielBuilder from "@/components/OrielBuilder.vue";
import OrielBuilderItem from "@/components/OrielBuilderItem.vue";
import OrielRuleBuilder from "@/components/OrielRuleBuilder.vue";
import OrielTextInput from "@/components/OrielTextInput.vue";
import OrielToggle from "@/components/OrielToggle.vue";
import { expandedItems, rowFromNodes, simpleRowValue } from "@/lib/itemFields";
import type { OrielNode } from "./protocol";

/**
 * Resolves a field type's initial value from its wire node. A field type may
 * declare one so OrielForm seeds the value when it walks the form subtree
 * (ADR-0011 D6); a host can register its own alongside a custom field.
 *
 * The ACTIVE registry rides along so a compound resolver can resolve its
 * children's own empty values per type (ADR-0063 V1). The repeater's seed used
 * to hard-code "" for any child without a wire default, which is right for a
 * text input and wrong for every compound child: a KeyValue inside a
 * server-expanded item submitted "" where a top-level one submits {}. A
 * resolver that needs no children ignores the argument.
 */
export type OrielFieldDefault = (node: OrielNode, registry: OrielRegistry) => unknown;

/** A component paired with its optional field default resolver. */
export interface OrielRegistryEntry {
    component: Component;
    fieldDefault?: OrielFieldDefault;
    /**
     * Whether this type owns every field value in its own subtree (ADR-0043).
     * A repeater does: its one key holds the whole ordered array, and the field
     * names inside its expanded items and its template describe positions within
     * that array rather than keys of the enclosing form. A form collecting them
     * as flat keys would submit them beside the array as nonsense.
     */
    ownsSubtreeState?: boolean;
}

/**
 * Exact-match lookup on the full type string per ADR-0002: no fallback,
 * no fuzzy resolution. Namespaced types (vendor:thing) are ordinary keys.
 */
export interface OrielRegistry {
    register(type: string, component: Component, fieldDefault?: OrielFieldDefault, ownsSubtreeState?: boolean): void;
    resolve(type: string): Component | undefined;
    fieldDefault(type: string): OrielFieldDefault | undefined;
    ownsSubtreeState(type: string): boolean;
}

/**
 * The rows a server-expanded repeater arrived with (ADR-0043). Read out of the
 * items' own field nodes rather than from a separate values prop, because there
 * is no separate values prop: the expansion IS the state.
 */
/**
 * A builder's rows, which are already the stored `{type, data}` shape because the
 * block's own field names say so. An unknown stored type has no fields to read, so
 * its data comes back off the placeholder the server emitted, which is what makes
 * BD5's tolerance a round trip rather than a deletion.
 */
/**
 * The fallback for a field inside an item that arrived with no wire default:
 * that TYPE's own empty value, resolved through the active registry, exactly
 * as the collection components resolve it (ADR-0063 V1). These two paths seed
 * the same rows and must agree; the form's copy hard-coding "" while the
 * component resolved per type is how an untouched KeyValue at depth submitted
 * "" where a top-level one submits {} — and seedFromWire() adopts the form's
 * copy as the truth, so the form's fallback was the one that shipped.
 */
function itemFieldDefault(registry: OrielRegistry): (node: OrielNode) => unknown {
    return (node) => registry.fieldDefault(node.type)?.(node, registry) ?? "";
}

function builderRows(node: OrielNode, registry: OrielRegistry): Array<Record<string, unknown>> {
    const field = typeof node.props?.name === "string" ? node.props.name : "";

    return expandedItems(node, "builder-item").map((item: OrielNode) => {
        const blockType = typeof item.props?.blockType === "string" ? item.props.blockType : "";

        if (item.props?.unknown === true) {
            const kept = item.props?.itemData;

            return { type: blockType, data: typeof kept === "object" && kept !== null ? { ...kept } : {} };
        }

        return { type: blockType, ...rowFromNodes(item.children ?? [], field, itemFieldDefault(registry)) };
    });
}

function repeaterRows(node: OrielNode, registry: OrielRegistry): unknown[] {
    const field = typeof node.props?.name === "string" ? node.props.name : "";

    // A simple() repeater's rows are the bare values themselves (ADR-0064 D1),
    // read through the same per-type resolver the keyed path takes — the
    // ADR-0063 seam: a mode that reinvented its seed fallback would re-create
    // the "" defect that section exists to record.
    if (node.props?.simple === true) {
        return expandedItems(node, "repeater-item").map(
            (item: OrielNode) => simpleRowValue(item.children ?? [], field, itemFieldDefault(registry)) ?? "",
        );
    }

    return expandedItems(node, "repeater-item").map((item: OrielNode) =>
        rowFromNodes(item.children ?? [], field, itemFieldDefault(registry)),
    );
}

function isRegistryEntry(value: Component | OrielRegistryEntry): value is OrielRegistryEntry {
    return typeof value === "object" && value !== null && "component" in value;
}

export function createRegistry(components: Record<string, Component | OrielRegistryEntry> = {}): OrielRegistry {
    const componentsByType = new Map<string, Component>();
    const fieldDefaultsByType = new Map<string, OrielFieldDefault>();
    const subtreeOwners = new Set<string>();

    const registry: OrielRegistry = {
        register(type, component, fieldDefault, ownsSubtreeState) {
            componentsByType.set(type, component);

            if (fieldDefault) {
                fieldDefaultsByType.set(type, fieldDefault);
            } else {
                fieldDefaultsByType.delete(type);
            }

            if (ownsSubtreeState === true) {
                subtreeOwners.add(type);
            } else {
                subtreeOwners.delete(type);
            }
        },
        resolve(type) {
            return componentsByType.get(type);
        },
        fieldDefault(type) {
            return fieldDefaultsByType.get(type);
        },
        ownsSubtreeState(type) {
            return subtreeOwners.has(type);
        },
    };

    for (const [type, entry] of Object.entries(components)) {
        if (isRegistryEntry(entry)) {
            registry.register(type, entry.component, entry.fieldDefault, entry.ownsSubtreeState);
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
        // ADR-0075: previous and next record inside the table's filtered,
        // ordered set. The adapter draws a server-computed descriptor; an absent
        // neighbour url is the edge, and the control is disabled rather than
        // removed so the boundary stays legible beside the position readout.
        "record-navigation": OrielRecordNavigation,
        grid: OrielGrid,
        section: OrielSection,
        // ADR-0086: the first consumer of the container chrome Section
        // ships. Its status is free-form on the wire; the server resolves
        // the colour, the default icon and the announcement.
        callout: OrielCallout,
        // ADR-0086: the chrome's second consumer. Not the TABLE's empty
        // state, which is chrome on the table and knows whether it is
        // filtered; this one is a node an author places.
        "empty-state": OrielEmptyState,
        // ADR-0086: the three stateless primes. None of them is its entry-side
        // namesake: an IconEntry and an ImageEntry serialize a RECORD cell,
        // while these are chrome an author places and carry no state path.
        icon: OrielIcon,
        image: OrielImage,
        "unordered-list": OrielUnorderedList,
        fieldset: OrielFieldset,
        tabs: OrielTabs,
        wizard: OrielWizard,
        flex: OrielFlex,
        heading: OrielHeading,
        // ADR-0059. Two types and no widget container: a stats overview is
        // a Grid of these, which is the composition finding rather than a gap.
        stat: OrielStat,
        chart: OrielChart,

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
        "code-entry": OrielCodeEntry,
        "key-value-entry": OrielKeyValueEntry,
        "repeatable-entry": OrielRepeatableEntry,
        "text-input": { component: OrielTextInput, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
        "textarea": { component: OrielTextarea, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
        // ADR-0056. Plain string state, seeded exactly like the other text
        // fields: the markdown IS the value, with no compound shape around it.
        "markdown-editor": { component: OrielMarkdownEditor, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
        // ADR-0057. Plain string state for the same reason: D2 elected v5's own
        // default, an HTML STRING, so the document model stays inside Tiptap and
        // never reaches the wire, the FormRequest or this seed.
        "rich-editor": { component: OrielRichEditor, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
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
        // ADR-0049. All four seed the empty string: a temporal field's value is
        // an ISO string (`Y-m-d\TH:i:s` or `H:i:s`), a colour's is a colour
        // string in its declared format, and a hidden field's is whatever scalar
        // it was given. None has a compound empty shape, so "" is the empty
        // value for each, exactly as it is for a text input.
        "date-time-picker": { component: OrielDateTimePicker, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
        "time-picker": { component: OrielTimePicker, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
        "color-picker": { component: OrielColorPicker, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
        // ADR-0076. Both are leaves seeding the empty string, and in both cases
        // that string IS the value contract rather than a placeholder for one: a
        // currency amount is a decimal string in major units ("1234.50"), and a
        // phone number is canonical E.164 ("+6421234567"). Neither seeds a
        // number, because neither submits one.
        "currency": { component: OrielCurrency, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
        "phone": { component: OrielPhone, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
        // A hidden field is a field like any other to the form walk: it is
        // registered WITH a resolver precisely so its value is collected,
        // submitted, and matched against the error bag (ADR-0032 T2's reveal
        // included) like every other field's.
        "hidden": { component: OrielHidden, fieldDefault: (node) => (node.props?.default as string | number | boolean | undefined) ?? "" },
        "radio": { component: OrielRadio, fieldDefault: (node) => (node.props?.default as string | number | boolean | undefined) ?? "" },
        // ADR-0091. Which default is right depends on multiple(), the same
        // scalar-or-list split Select has.
        "toggle-buttons": {
            component: OrielToggleButtons,
            fieldDefault: (node) =>
                (node.props?.default as string | number | boolean | Array<string | number | boolean> | undefined) ?? (node.props?.multiple === true ? [] : ""),
        },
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
        // ADR-0105. A number, or one per handle; unset, the padded minimum.
        "slider": { component: OrielSlider, fieldDefault: (node) => sliderSeed((node.props ?? {}) as SliderConfig) },
        "key-value": { component: OrielKeyValue, fieldDefault: (node) => (node.props?.default as Record<string, string> | undefined) ?? {} },
        // ADR-0043. The default is derived from the items the SERVER expanded, so
        // an edit form's initial value is already right without a fetch and
        // without the client reimplementing fill(): each item's fields carry the
        // defaults the server resolved for them, a retained upload token
        // included. `repeater-item` is a boundary the repeater renders itself, so
        // it is registered only so the type resolves at all.
        "repeater": {
            component: OrielRepeater,
            fieldDefault: (node, registry) => repeaterRows(node, registry),
            ownsSubtreeState: true,
        },
        "repeater-item": OrielRepeaterItem,
        // ADR-0043 B1. Same seam as the repeater: one key holding the whole
        // ordered array, and ownsSubtreeState so the form stops collecting the
        // block field names beneath it as flat keys. `builder-item` is a boundary
        // the builder renders itself, registered only so the type resolves.
        "builder": {
            component: OrielBuilder,
            fieldDefault: (node, registry) => builderRows(node, registry),
            ownsSubtreeState: true,
        },
        "builder-item": OrielBuilderItem,
        // ADR-0054. The rule tree is the whole value under one key, so it owns
        // its subtree state like the repeater and the builder do — but for a
        // different reason: not because a nested form collects names beneath it,
        // but because there are no names beneath it at all. Its settings
        // controls resolve against the row's own context, never the form's.
        // The default is the EMPTY tree rather than a seeded rule, because a
        // query builder with a rule already in it filters a table nobody asked
        // to filter.
        "rule-builder": {
            component: OrielRuleBuilder,
            fieldDefault: () => [],
            ownsSubtreeState: true,
        },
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
