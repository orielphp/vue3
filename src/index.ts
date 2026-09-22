// THE EXPORT SET AND THE REGISTRY SET ARE NOT THE SAME SET, and the difference
// is functional rather than an oversight. Six components are registered here
// and NOT exported (OrielBuilder, OrielBuilderItem, OrielRepeater,
// OrielRepeaterItem, OrielRuleBuilder, OrielWizard): the registry resolves them
// from a wire type string, nothing imports them by name, and exporting them
// would manufacture a public contract for a class of component that has none.
// Six are exported and NOT registered (OrielRenderer, OrielNodeRenderer,
// OrielPage, OrielToaster, OrielModalHost, OrielGlobalSearch): a host
// application mounts these in its own layout, so their props ARE a public
// contract, documented as carefully as a node (ADR-0052 D2). Recorded here
// after the set difference was filed three times as residue (2026-09-04).
//
// ONE ORIEL APP PER PAGE, and that is a scope decision rather than an
// oversight. Vue's `useId()` is unique per APP INSTANCE, so two Oriel apps
// mounted on one page mint the SAME ids, and a `<label for>` then resolves
// document-wide to whichever rendered first. Mounting more than one Oriel app
// on a single page is therefore out of scope: a host that needs it owns the
// collision. The honest alternative was an Oriel-wide id minter plus an
// `app.config.idPrefix` requirement, and it was refused because the vendored
// reka tree calls `useId()` too and rule 2 keeps it byte-identical, so a fix
// inside Oriel's own adapters would read as complete while reka's ids kept
// colliding. Stated here once, in the shape ADR-0052 D2 is stated above,
// rather than in each of the 26 components that would have to repeat it
// (the ninth election's verdict 6, executed 2026-09-10 by the tenth's bundle 3).
export type { OrielEnvelope, OrielNode } from "./protocol";
export { REACTIVE_KEY, SUPPORTED_PROTOCOL } from "./protocol";
export type { OrielRegistry } from "./registry";
export { createDefaultRegistry, createRegistry } from "./registry";
// ADR-0024 D3 documents the curated icon registry as something "a host extends
// with registerIcons()", but the function was never exported, so that path was
// unreachable from the published package. Found while giving a Builder block an
// icon(), which is the first author-supplied icon name a host has had to supply
// itself. Exporting it is what makes the documented contract true.
export { registerIcons, resolveIcon } from "@/lib/iconRegistry";
// ADR-0082: the Chart.js plugin seam, exported for the same reason
// registerIcons() is. A plugin is a JavaScript object with hook functions on
// it, so there is no wire shape for one and v5's own answer is a JavaScript
// registration too. This is a HOST-facing contract rather than a node, which
// is the rule for what belongs in this file.
export { registerChartPlugins } from "@/lib/chart";
export { default as OrielRenderer } from "@/components/OrielRenderer";
export { default as OrielNodeRenderer } from "@/components/OrielNodeRenderer";
export { default as OrielPage } from "@/components/OrielPage";
export { default as OrielRecordNavigation } from "@/components/OrielRecordNavigation.vue";
export { default as OrielRegion } from "@/components/OrielRegion";
export { default as OrielStack } from "@/components/OrielStack.vue";
export { default as OrielSection } from "@/components/OrielSection.vue";
export { default as OrielGrid } from "@/components/OrielGrid.vue";
export { default as OrielFieldset } from "@/components/OrielFieldset.vue";
export { default as OrielTabs } from "@/components/OrielTabs.vue";
export { default as OrielFlex } from "@/components/OrielFlex.vue";
export { default as OrielHeading } from "@/components/OrielHeading.vue";
export { default as OrielText } from "@/components/OrielText.vue";
export { default as OrielBadge } from "@/components/OrielBadge.vue";
// ADR-0059: the two widget nodes.
export { default as OrielStat } from "@/components/OrielStat.vue";
export { default as OrielChart } from "@/components/OrielChart.vue";
export { default as OrielForm } from "@/components/OrielForm.vue";
export { default as OrielTextInput } from "@/components/OrielTextInput.vue";
export { default as OrielMarkdownEditor } from "@/components/OrielMarkdownEditor.vue";
export { default as OrielRichEditor } from "@/components/OrielRichEditor.vue";
export { default as OrielTextarea } from "@/components/OrielTextarea.vue";
export { default as OrielCheckbox } from "@/components/OrielCheckbox.vue";
export { default as OrielToggle } from "@/components/OrielToggle.vue";
export { default as OrielSelect } from "@/components/OrielSelect.vue";
export { default as OrielDatePicker } from "@/components/OrielDatePicker.vue";
export { default as OrielDateTimePicker } from "@/components/OrielDateTimePicker.vue";
export { default as OrielTimePicker } from "@/components/OrielTimePicker.vue";
export { default as OrielColorPicker } from "@/components/OrielColorPicker.vue";
export { default as OrielCurrency } from "@/components/OrielCurrency.vue";
export { default as OrielHidden } from "@/components/OrielHidden.vue";
export { default as OrielPhone } from "@/components/OrielPhone.vue";
export { default as OrielRadio } from "@/components/OrielRadio.vue";
export { default as OrielCheckboxList } from "@/components/OrielCheckboxList.vue";
export { default as OrielToggleButtons } from "@/components/OrielToggleButtons.vue";
export { default as OrielFileUpload } from "@/components/OrielFileUpload.vue";
export { default as OrielTagsInput } from "@/components/OrielTagsInput.vue";
export { default as OrielKeyValue } from "@/components/OrielKeyValue.vue";
export { default as OrielTable } from "@/components/OrielTable.vue";
export { default as OrielInfolist } from "@/components/OrielInfolist.vue";
export { default as OrielTextEntry } from "@/components/OrielTextEntry.vue";
export { default as OrielIconEntry } from "@/components/OrielIconEntry.vue";
export { default as OrielImageEntry } from "@/components/OrielImageEntry.vue";
export { default as OrielCodeEntry } from "@/components/OrielCodeEntry.vue";
export { default as OrielColorEntry } from "@/components/OrielColorEntry.vue";
export { default as OrielKeyValueEntry } from "@/components/OrielKeyValueEntry.vue";
export { default as OrielRepeatableEntry } from "@/components/OrielRepeatableEntry.vue";
export { default as OrielAction } from "@/components/OrielAction.vue";
export { default as OrielActionGroup } from "@/components/OrielActionGroup.vue";
export { default as OrielToaster } from "@/components/OrielToaster.vue";
export { default as OrielModalHost } from "@/components/OrielModalHost.vue";
// The third host-mounted surface (ADR-0052 D2): mounted in the application's
// own layout, not by the wire, so its props are a public contract.
export { default as OrielGlobalSearch } from "@/components/OrielGlobalSearch.vue";
export { GLOBAL_SEARCH_DEBOUNCE_MS, tolerantGroups, useGlobalSearch } from "@/composables/orielGlobalSearch";
export type { GlobalSearchResult } from "@/composables/orielGlobalSearch";
export type { OrielFormContext } from "@/composables/orielForm";
export { orielFormKey, useOrielField } from "@/composables/orielForm";
export { useOrielModals } from "@/composables/orielModals";
