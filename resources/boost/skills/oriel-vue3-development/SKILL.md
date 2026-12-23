---
name: oriel-vue3-development
description: Sets up and extends the Vue side of an Oriel application. Use when installing or configuring @orielphp/vue3, theming or restyling Oriel's components, writing a custom component, field or column in Vue, using the shell or render hook slots, or debugging something that does not draw.
---

# Oriel Vue renderer

`@orielphp/vue3` draws the JSON tree the `oriel/oriel` PHP package sends over Inertia. The tree decides what a page shows, so change content in PHP and change drawing here. Builder work belongs to the `oriel-development` skill.

Import only from `@orielphp/vue3`, `@orielphp/vue3/oriel.css` and `@orielphp/vue3/tokens.css`. Those are the published entry points. The package's type declarations list the exported names.

## Setting up

- The stylesheet is one import after Tailwind: `@import '@orielphp/vue3/oriel.css';`. The app defines the shadcn base tokens and its `dark` variant. An app with no shadcn base imports `@orielphp/vue3/tokens.css` first.
- The app has an Inertia page named `OrielPage` that renders the `OrielPage` component with the `envelope`, `title` and `regions` props, and a layout that persists across visits.
- That layout mounts `OrielModalHost` and `OrielToaster` once. `OrielShell` is the ready made layout.
- Optional widgets need their npm package installed: `easymde`, `chart.js`, `cropperjs`, `nouislider`, `vue-currency-input` and the Tiptap packages.
- Server side rendering is not supported.

Full steps: https://oriel.mintlify.site/introduction/installation and https://oriel.mintlify.site/introduction/getting-started

## Configuring

One `app.use(createOriel())` call installs everything app wide. Its options are `components`, `plugins` and `teleportTo`.

```ts
import { createOriel } from '@orielphp/vue3';

app.use(createOriel({ teleportTo: '#oriel-overlays' }));
```

- Dialogs, popovers, menus and selects draw on `body`, outside a themed wrapper. `teleportTo` moves them into an element inside it, which must exist when an overlay opens and must not be transformed, filtered or its own stacking context.
- A name in PHP's `icon()` resolves through the icon registry. The built in set is small, so add the rest with `registerIcons({ 'folder-kanban': FolderKanban })`. `registerChartPlugins()` adds Chart.js plugins.
- Right to left follows `dir="rtl"` on the `html` element. A `dir` elsewhere does not move the shell.

## Working rules

- Restyle from the application's stylesheet: tokens first, then a `data-slot` selector. Utility classes, child order, `data-oriel-*` attributes and `oriel-*` classes are internal.
- Replace or add a component by registering a type, and leave the files in `node_modules` as they are.
- A development placeholder naming a type, or a production notice that part of the page could not be displayed, means the registry the page uses lacks that type. The console names it in both.

## Reference

Read the file for the job.

- [Custom components, fields and columns](references/custom-components.md)
- [Theming and restyling](references/theming.md)
- [The shell and render hook slots](references/shell-and-hooks.md)

## Verify

Run the application's asset build and its tests, then look at the page in light and dark.
