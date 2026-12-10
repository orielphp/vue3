/*
 * The form family: what a page downloads only when its tree carries a form or an editable input.
 * Every member the registry draws from it is exported here and loaded through one dynamic import
 * (lazyFamily), so a page with eight field types makes one request. The six adapters with their
 * own chunks (the rich editor, the date, time and colour pickers, the rule builder) are not in it
 * (ADR-0175).
 */
export { default as OrielBuilder } from "@/components/OrielBuilder.vue";
export { default as OrielBuilderItem } from "@/components/OrielBuilderItem.vue";
export { default as OrielCheckbox } from "@/components/OrielCheckbox.vue";
export { default as OrielCheckboxList } from "@/components/OrielCheckboxList.vue";
export { default as OrielCurrency } from "@/components/OrielCurrency.vue";
export { default as OrielFileUpload } from "@/components/OrielFileUpload.vue";
export { default as OrielForm } from "@/components/OrielForm.vue";
export { default as OrielFusedGroup } from "@/components/OrielFusedGroup.vue";
export { default as OrielHidden } from "@/components/OrielHidden.vue";
export { default as OrielKeyValue } from "@/components/OrielKeyValue.vue";
export { default as OrielMarkdownEditor } from "@/components/OrielMarkdownEditor.vue";
export { default as OrielPhone } from "@/components/OrielPhone.vue";
export { default as OrielRadio } from "@/components/OrielRadio.vue";
export { default as OrielRepeater } from "@/components/OrielRepeater.vue";
export { default as OrielRepeaterItem } from "@/components/OrielRepeaterItem.vue";
export { default as OrielSelect } from "@/components/OrielSelect.vue";
export { default as OrielSlider } from "@/components/OrielSlider.vue";
export { default as OrielTagsInput } from "@/components/OrielTagsInput.vue";
export { default as OrielTextarea } from "@/components/OrielTextarea.vue";
export { default as OrielTextInput } from "@/components/OrielTextInput.vue";
export { default as OrielToggle } from "@/components/OrielToggle.vue";
export { default as OrielToggleButtons } from "@/components/OrielToggleButtons.vue";
export { default as OrielWizard } from "@/components/OrielWizard.vue";
