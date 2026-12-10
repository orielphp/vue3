import type { Component, InjectionKey, Ref } from "vue";
import OrielAction from "@/components/OrielAction.vue";
import OrielActionGroup from "@/components/OrielActionGroup.vue";
import OrielBadge from "@/components/OrielBadge.vue";
import OrielChart from "@/components/OrielChart.vue";
import OrielAccountWidget from "@/components/OrielAccountWidget.vue";
import OrielCodeEntry from "@/components/OrielCodeEntry.vue";
import OrielColorEntry from "@/components/OrielColorEntry.vue";
import OrielFieldset from "@/components/OrielFieldset.vue";
import OrielFlex from "@/components/OrielFlex.vue";
import OrielGrid from "@/components/OrielGrid.vue";
import OrielHeading from "@/components/OrielHeading.vue";
import OrielIconEntry from "@/components/OrielIconEntry.vue";
import OrielImageEntry from "@/components/OrielImageEntry.vue";
import OrielInfolist from "@/components/OrielInfolist.vue";
import OrielKeyValueEntry from "@/components/OrielKeyValueEntry.vue";
import OrielRepeatableEntry from "@/components/OrielRepeatableEntry.vue";
import OrielCallout from "@/components/OrielCallout.vue";
import OrielSubNavigation from "@/components/OrielSubNavigation.vue";
import OrielEmptyState from "@/components/OrielEmptyState.vue";
import OrielIcon from "@/components/OrielIcon.vue";
import OrielImage from "@/components/OrielImage.vue";
import OrielUnorderedList from "@/components/OrielUnorderedList.vue";
import OrielSection from "@/components/OrielSection.vue";
import OrielTabs from "@/components/OrielTabs.vue";
import OrielRegion from "@/components/OrielRegion";
import OrielStack from "@/components/OrielStack.vue";
import OrielStat from "@/components/OrielStat.vue";
import OrielText from "@/components/OrielText.vue";
import { sliderSeed, type SliderConfig } from "@/lib/slider";
import OrielTextEntry from "@/components/OrielTextEntry.vue";
import { expandedItems, rowFromNodes, simpleRowValue } from "@/lib/itemFields";
import { startAnnouncedFamilies } from "@/lib/announcedFamilies";
import { lazyComponent, lazyFamily, lazyState } from "@/lib/lazyComponent";
import { containerPlaceholder, formPlaceholder, lineFieldPlaceholder, richEditorPlaceholder, ruleBuilderPlaceholder, tablePlaceholder } from "@/components/OrielLazyPlaceholders";
import type { OrielNode } from "./protocol";

/*
 * The components a page pays for only when its tree carries them, module level so every registry
 * shares one load (ADR-0175).
 *
 * Two families, each one chunk: the table, and the form with every field, the wizard, the builder
 * and the repeater. A tree that carries a member holds its draw until the chunk lands, so these
 * placeholders show only past the bound or after a failed load.
 */
const tableFamily = lazyFamily(() => import("@/families/table"));
const formFamily = lazyFamily(() => import("@/families/form"));

const OrielTable = tableFamily("OrielTable", tablePlaceholder());
// Exported for the modal, which draws a form around its fields without a node. Typed as the form it
// draws, which receives every prop through the wrapper.
export const OrielForm = formFamily("OrielForm", formPlaceholder()) as typeof import("@/components/OrielForm.vue").default;
const OrielTextInput = formFamily("OrielTextInput", lineFieldPlaceholder());
const OrielTextarea = formFamily("OrielTextarea", lineFieldPlaceholder("h-16"));
const OrielMarkdownEditor = formFamily("OrielMarkdownEditor", lineFieldPlaceholder("h-48"));
const OrielSelect = formFamily("OrielSelect", lineFieldPlaceholder());
const OrielCheckbox = formFamily("OrielCheckbox", lineFieldPlaceholder("h-5"));
const OrielToggle = formFamily("OrielToggle", lineFieldPlaceholder("h-5"));
const OrielCurrency = formFamily("OrielCurrency", lineFieldPlaceholder());
const OrielPhone = formFamily("OrielPhone", lineFieldPlaceholder());
const OrielHidden = formFamily("OrielHidden", () => null);
const OrielRadio = formFamily("OrielRadio", lineFieldPlaceholder());
const OrielToggleButtons = formFamily("OrielToggleButtons", lineFieldPlaceholder());
const OrielCheckboxList = formFamily("OrielCheckboxList", lineFieldPlaceholder());
const OrielFileUpload = formFamily("OrielFileUpload", lineFieldPlaceholder("h-24"));
const OrielTagsInput = formFamily("OrielTagsInput", lineFieldPlaceholder());
const OrielSlider = formFamily("OrielSlider", lineFieldPlaceholder());
const OrielKeyValue = formFamily("OrielKeyValue", lineFieldPlaceholder("h-16"));
const OrielRepeater = formFamily("OrielRepeater", containerPlaceholder(true));
const OrielRepeaterItem = formFamily("OrielRepeaterItem", containerPlaceholder());
const OrielBuilder = formFamily("OrielBuilder", containerPlaceholder(true));
const OrielBuilderItem = formFamily("OrielBuilderItem", containerPlaceholder());
const OrielWizard = formFamily("OrielWizard", containerPlaceholder());
const OrielFusedGroup = formFamily("OrielFusedGroup", containerPlaceholder(true));

startAnnouncedFamilies({ table: lazyState(OrielTable), form: lazyState(OrielForm) });

/*
 * The heaviest adapters whose final box their props predict, each in its own chunk with a
 * placeholder of that box, drawn at once and never held for.
 */
// Lazy, so the entry's static graph never reaches Tiptap. Typed as the editor it draws, which
// receives every prop through the wrapper.
const OrielRichEditor = lazyComponent(() => import("@/components/OrielRichEditor.vue"), richEditorPlaceholder(), { preload: false }) as typeof import("@/components/OrielRichEditor.vue").default;
const OrielDatePicker = lazyComponent(() => import("@/components/OrielDatePicker.vue"), lineFieldPlaceholder());
const OrielDateTimePicker = lazyComponent(() => import("@/components/OrielDateTimePicker.vue"), lineFieldPlaceholder());
const OrielTimePicker = lazyComponent(() => import("@/components/OrielTimePicker.vue"), lineFieldPlaceholder());
const OrielColorPicker = lazyComponent(() => import("@/components/OrielColorPicker.vue"), lineFieldPlaceholder());
const OrielRuleBuilder = lazyComponent(() => import("@/components/OrielRuleBuilder.vue"), ruleBuilderPlaceholder());

/**
 * Resolves a field type's initial value from its wire node, which OrielForm seeds when it walks
 * the form subtree; a host can register one alongside a custom field. The active registry rides
 * along so a compound resolver can resolve its children's empty values per type (a KeyValue child
 * seeds {}, not ""). A resolver that needs no children ignores it.
 */
export type OrielFieldDefault = (node: OrielNode, registry: OrielRegistry) => unknown;

export interface OrielRegistryEntry {
    component: Component;
    fieldDefault?: OrielFieldDefault;
    /**
     * Whether this type owns every field value in its own subtree. A repeater does: its one key
     * holds the whole ordered array, and the field names inside its items and template describe
     * positions in that array, so a form collecting them as flat keys would submit nonsense beside
     * it.
     */
    ownsSubtreeState?: boolean;
}

/**
 * Exact-match lookup on the full type string: no fallback, no fuzzy resolution. Namespaced types
 * (vendor:thing) are ordinary keys.
 */
export interface OrielRegistry {
    register(type: string, component: Component, fieldDefault?: OrielFieldDefault, ownsSubtreeState?: boolean): void;
    resolve(type: string): Component | undefined;
    fieldDefault(type: string): OrielFieldDefault | undefined;
    ownsSubtreeState(type: string): boolean;
}

/**
 * The fallback for a field inside an item that arrived with no wire default: that type's own empty
 * value, resolved through the active registry as the collection components resolve it. The two
 * paths seed the same rows and must agree, or an untouched nested KeyValue would submit "" where a
 * top-level one submits {}.
 */
function itemFieldDefault(registry: OrielRegistry): (node: OrielNode) => unknown {
    return (node) => registry.fieldDefault(node.type)?.(node, registry) ?? "";
}

/**
 * A builder's rows, already the stored `{type, data}` shape because the block's own field names
 * say so. An unknown stored type has no fields to read, so its data comes back off the placeholder
 * the server emitted, which makes the tolerance a round trip rather than a deletion.
 */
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

/**
 * The rows a server-expanded repeater arrived with, read out of the items' own field nodes:
 * there is no separate values prop, because the expansion is the state.
 */
function repeaterRows(node: OrielNode, registry: OrielRegistry): unknown[] {
    const field = typeof node.props?.name === "string" ? node.props.name : "";

    // A simple() repeater's rows are the bare values themselves, read through the same per-type
    // resolver as the keyed path.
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
 * A registry pre-registered with the core components; the argument registers or overrides on top.
 * The field types carry the default-value resolvers OrielForm consults to seed initial state.
 */
export function createDefaultRegistry(components: Record<string, Component | OrielRegistryEntry> = {}): OrielRegistry {
    return createRegistry({
        stack: OrielStack,
        // A placeholder, not a container: it renders the nodes the page's `regions` prop holds
        // under its name, through the same node renderer as any other child.
        region: OrielRegion,
        grid: OrielGrid,
        section: OrielSection,
        // A callout's status is free-form on the wire; the server resolves the colour, the default
        // icon and the announcement.
        callout: OrielCallout,
        // A record page's sibling pages around its content (v5's record sub navigation).
        "sub-navigation": OrielSubNavigation,
        // Not the table's empty state, which is chrome on the table and knows whether it is
        // filtered; this one is a node an author places.
        "empty-state": OrielEmptyState,
        // Three stateless primes. None is its entry-side namesake: an IconEntry or ImageEntry
        // serializes a record cell, while these are chrome an author places, with no state path.
        icon: OrielIcon,
        image: OrielImage,
        "unordered-list": OrielUnorderedList,
        fieldset: OrielFieldset,
        "fused-group": OrielFusedGroup,
        tabs: OrielTabs,
        wizard: OrielWizard,
        flex: OrielFlex,
        heading: OrielHeading,
        // Two types and no widget container: a stats overview is a Grid of these.
        stat: OrielStat,
        chart: OrielChart,
        "account-widget": OrielAccountWidget,

        text: OrielText,
        badge: OrielBadge,
        "form": OrielForm,
        "table": OrielTable,
        // An infolist entry is a column outside a table, and none seed a form default (they are
        // read-only).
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
        // Plain string state: the markdown is the value.
        "markdown-editor": { component: OrielMarkdownEditor, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
        // Plain string state: the value is an HTML string, v5's default, so the document model
        // stays inside Tiptap.
        "rich-editor": { component: OrielRichEditor, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
        // A multiple() select is array state: it seeds [] when the wire carries no default.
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
        // All four seed the empty string: a temporal field's value is an ISO string
        // (`Y-m-d\TH:i:s` or `H:i:s`), a colour's is a colour string in its declared format, and a
        // hidden field's is whatever scalar it was given. None has a compound empty shape.
        "date-time-picker": { component: OrielDateTimePicker, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
        "time-picker": { component: OrielTimePicker, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
        "color-picker": { component: OrielColorPicker, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
        // Both seed the empty string, which is the value contract: a currency amount is a decimal
        // string in major units ("1234.50"), a phone number canonical E.164 ("+6421234567").
        // Neither submits a number.
        "currency": { component: OrielCurrency, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
        "phone": { component: OrielPhone, fieldDefault: (node) => (node.props?.default as string | undefined) ?? "" },
        // A hidden field is registered with a resolver so its value is collected, submitted and
        // matched against the error bag like every other field's.
        "hidden": { component: OrielHidden, fieldDefault: (node) => (node.props?.default as string | number | boolean | undefined) ?? "" },
        "radio": { component: OrielRadio, fieldDefault: (node) => (node.props?.default as string | number | boolean | undefined) ?? "" },
        // Which default is right depends on multiple(), the same scalar-or-list
        // split Select has.
        "toggle-buttons": {
            component: OrielToggleButtons,
            fieldDefault: (node) =>
                (node.props?.default as string | number | boolean | Array<string | number | boolean> | undefined) ?? (node.props?.multiple === true ? [] : ""),
        },
        "checkbox-list": { component: OrielCheckboxList, fieldDefault: (node) => (node.props?.default as Array<string | number | boolean> | undefined) ?? [] },
        // The value is a token string, or an array of them under multiple(): the empty shape
        // follows that flag rather than the type alone.
        "file-upload": {
            component: OrielFileUpload,
            fieldDefault: (node) =>
                (node.props?.default as string | string[] | undefined) ?? (node.props?.multiple === true ? [] : ""),
        },
        "tags-input": { component: OrielTagsInput, fieldDefault: (node) => (node.props?.default as string[] | undefined) ?? [] },
        // A number, or one per handle; unset, the padded minimum.
        "slider": { component: OrielSlider, fieldDefault: (node) => sliderSeed((node.props ?? {}) as SliderConfig) },
        "key-value": { component: OrielKeyValue, fieldDefault: (node) => (node.props?.default as Record<string, string> | undefined) ?? {} },
        // The default is derived from the items the server expanded, so an edit form's initial
        // value is right without a fetch or a client fill(): each item's fields carry their
        // server-resolved defaults, a retained upload token included. `repeater-item` is a
        // boundary the repeater renders itself, registered only so the type resolves.
        "repeater": {
            component: OrielRepeater,
            fieldDefault: (node, registry) => repeaterRows(node, registry),
            ownsSubtreeState: true,
        },
        "repeater-item": OrielRepeaterItem,
        // Same seam as the repeater: one key holding the whole ordered array, and ownsSubtreeState
        // so the form does not collect the block field names beneath it as flat keys.
        // `builder-item` is registered only so the type resolves.
        "builder": {
            component: OrielBuilder,
            fieldDefault: (node, registry) => builderRows(node, registry),
            ownsSubtreeState: true,
        },
        "builder-item": OrielBuilderItem,
        // The rule tree is the whole value under one key, so it owns its subtree state, here
        // because there are no names beneath it at all: its settings controls resolve against the
        // row's own context. The default is the empty tree, because a query builder with a rule
        // already in it filters a table nobody asked to filter.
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
