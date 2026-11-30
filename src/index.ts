// The export set and the registry set differ on purpose. Six components are registered but not
// exported (OrielBuilder, OrielBuilderItem, OrielRepeater, OrielRepeaterItem, OrielRuleBuilder,
// OrielWizard): the registry resolves them from a wire type and nothing imports them by name. Eight
// are exported but not registered (OrielRenderer, OrielNodeRenderer, OrielPage, OrielSimplePage, OrielToaster,
// OrielModalHost, OrielGlobalSearch, OrielShell): a host mounts them in its own layout, so their
// props are a public contract.
//
// One Oriel app per page. Vue's `useId()` is unique per app instance, so two Oriel apps on one
// page mint the same ids and a `<label for>` resolves to whichever rendered first. An Oriel-wide
// id minter would not fix it, because the vendored reka tree calls `useId()` too and stays
// byte-identical.
export type { OrielEnvelope, OrielNode } from "./protocol";
export { REACTIVE_KEY, SUPPORTED_PROTOCOL } from "./protocol";
export type { OrielRegistry } from "./registry";
export { createDefaultRegistry, createRegistry } from "./registry";
export { registerIcons, resolveIcon } from "@/lib/iconRegistry";
// The Chart.js plugin seam. A plugin is a JavaScript object with hook functions, so it has no wire
// shape; v5's answer is a JavaScript registration too.
export { registerChartPlugins } from "@/lib/chart";
export { default as OrielRenderer } from "@/components/OrielRenderer";
export { default as OrielNodeRenderer } from "@/components/OrielNodeRenderer";
export { default as OrielPage } from "@/components/OrielPage";
export { default as OrielSimplePage } from "@/components/OrielSimplePage.vue";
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
export { default as OrielStat } from "@/components/OrielStat.vue";
export { default as OrielChart } from "@/components/OrielChart.vue";
export { default as OrielForm } from "@/components/OrielForm.vue";
export { default as OrielTextInput } from "@/components/OrielTextInput.vue";
export { default as OrielMarkdownEditor } from "@/components/OrielMarkdownEditor.vue";
export { OrielRichEditor } from "./registry";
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
// Mounted in the application's own layout rather than by the wire, so its props are a public
// contract.
export { default as OrielGlobalSearch } from "@/components/OrielGlobalSearch.vue";
export { GLOBAL_SEARCH_DEBOUNCE_MS, tolerantGroups, useGlobalSearch } from "@/composables/orielGlobalSearch";
// The default application shell (ADR-0154), host mounted as its persistent layout.
export { default as OrielShell } from "@/components/OrielShell.vue";
export type { OrielShellLabels, OrielShellSearch } from "@/components/OrielShell.vue";
export type { OrielShellUser } from "@/components/shell/OrielShellUserMenu.vue";
export type { GlobalSearchResult } from "@/composables/orielGlobalSearch";
export type { OrielFormContext } from "@/composables/orielForm";
export { orielFormKey, useOrielField } from "@/composables/orielForm";
export { useOrielModals } from "@/composables/orielModals";
export { useOrielNavigation } from "@/composables/orielNavigation";
export type { OrielBreadcrumb, OrielNavigation, OrielNavigationGroup, OrielNavigationItem } from "@/composables/orielNavigation";
