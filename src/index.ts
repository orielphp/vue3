// Only a host-mounted surface is exported (ADR-0052 D2): the eight components below that a host mounts
// in its own layout (OrielRenderer, OrielNodeRenderer, OrielPage, OrielSimplePage, OrielToaster,
// OrielModalHost, OrielGlobalSearch, OrielShell), so their props are a public contract. No registered
// component is exported; a host reaches one through the registry, `createDefaultRegistry().resolve(type)`.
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
export type { OrielInstance, OrielOptions, OrielPlugin } from "./plugin";
export { createOriel } from "./plugin";
// The Chart.js plugin seam. A plugin is a JavaScript object with hook functions, so it has no wire
// shape; v5's answer is a JavaScript registration too.
export { registerChartPlugins } from "@/lib/chart";
export { default as OrielRenderer } from "@/components/OrielRenderer";
export { default as OrielNodeRenderer } from "@/components/OrielNodeRenderer";
export { default as OrielPage } from "@/components/OrielPage";
export { default as OrielSimplePage } from "@/components/OrielSimplePage.vue";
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
export { holdsActiveChild, isNavigationItemActive, useOrielNavigation } from "@/composables/orielNavigation";
// The shell's render hook points (ADR-0179): a host with its own chrome draws them with the slot.
export { default as OrielHookSlot } from "@/components/OrielHookSlot";
export { useOrielHooks } from "@/composables/orielHooks";
export type { OrielHookPoint, OrielHooks } from "@/composables/orielHooks";
export { useOrielBroadcast } from "@/composables/orielBroadcast";
export type { OrielBroadcastOptions } from "@/composables/orielBroadcast";
export type { OrielEcho, OrielEchoChannel } from "@/lib/echo";
export type { OrielBreadcrumb, OrielNavigation, OrielNavigationGroup, OrielNavigationItem } from "@/composables/orielNavigation";
