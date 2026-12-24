# @orielphp/vue3

The Vue 3 renderer for Oriel, a server driven UI framework for Laravel. It renders the JSON component tree that the oriel PHP package serializes over Inertia.

## Documentation

The guide for using Oriel is the documentation site at [oriel.mintlify.site](https://oriel.mintlify.site). It covers installation, pages, tables, forms, actions, notifications, theming and extending the renderer. This README covers only installing and developing the renderer package itself.

## Installation

This is a pre 1.0 release, and the API can still change before 1.0. A host application needs Vue 3, Inertia and Tailwind CSS 4.1 or newer with the shadcn-vue token convention, and takes three steps.

Install the package. It needs `vue` and `@inertiajs/vue3`, which a Vue and Inertia application already has.

```bash
npm install @orielphp/vue3
```

Add one line to the host's Tailwind CSS entry (the file that does `@import "tailwindcss"`). It is the whole theming contract: it registers the reka-nova state variants the vendored components depend on, points Tailwind's content scanner at the built renderer, adds the `success` / `warning` / `info` palette, and folds in the toaster's structural CSS. It also gives every enabled button and button like role (tab, switch, checkbox, radio, menu item, option) the pointer cursor in the base layer, as Filament v5 does, leaving disabled ones on the default cursor; a cursor utility on an element still wins.

```css
@import "@orielphp/vue3/oriel.css";
```

A host that does not already define the shadcn base tokens (`--primary`, `--destructive`, and so on) imports the full token set instead, which carries the base surfaces and the Oriel additions together.

```css
@import "@orielphp/vue3/tokens.css";
```

Mount the toaster once, near the app root, so server notifications can render. It takes the host's resolved appearance so its light and dark styling follows the page; pass `"light"`, `"dark"`, or `"system"` (the default).

```vue
<script setup lang="ts">
import { OrielToaster } from "@orielphp/vue3";
</script>

<template>
  <OrielToaster :theme="resolvedAppearance" />
</template>
```

No separate import of `vue-sonner/style.css` is needed; `oriel.css` folds it in.

## Accessibility

The palette's fallback values clear WCAG AA (4.5:1) for normal text in both light and dark modes, and the playground browser suite gates every page on axe at the serious level (ADR-0009, amended). A host that overrides a token owns its own contrast; the shipped fallbacks are a floor, not a ceiling.

A button that draws custom content (a copyable cell, a cell or record action, an entry action) is named by its label in a visually hidden span followed by the content it draws, so its accessible name always holds its visible text. `OrielAction`'s `contentName` prop, which set that name directly, was removed for this on 2026-11-27, a day after it was added; nothing documented used it.

## Local development / linked packages

Installing from npm needs none of this section. To work on the renderer, clone this repository and link it into an application. This package is developed through a local link from the oriel-playground application, which consumes the built `dist` output via the npm `file:` protocol while `npm run dev` keeps rebuilding it. Consumers use the built `dist`, never `src`, so a source change is only visible after a rebuild (`npm run build`, or `npm run dev` for watch). When the package's own dependencies change, the linked host re-runs `npm install` so the `file:` link re-resolves. The playground's `vite.config.ts` dedupes the shared runtime singletons (`vue`, `reka-ui`, `@inertiajs/vue3`, `vue-sonner`) across the app and the linked renderer; a second copy of any of them breaks Inertia's page context or drops toasts.

## Licence

MIT, see `LICENSE`. Third party software the renderer depends on, wraps, or restates is listed in `NOTICES.md`.
