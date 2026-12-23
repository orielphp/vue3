# The shell and render hook slots

`OrielShell` is the persistent layout: give it to Inertia for the `OrielPage` page. It draws the `orielNavigation` prop the server shares, takes a `user` prop for the user menu, and has slots such as `header`, `brand` and `search` to replace its parts. Its `topNavigation` prop moves the navigation into the top bar. `OrielGlobalSearch` mounts the command palette anywhere else.

## Render hooks in your own chrome

PHP registers the nodes and `OrielShell` draws them. A layout of your own mounts the points it keeps:

```vue
<script setup lang="ts">
import { OrielHookSlot, useOrielHooks } from '@orielphp/vue3';

const hooks = useOrielHooks();
</script>

<template>
    <header v-if="hooks.has('content-before')">
        <OrielHookSlot name="content-before" />
    </header>
    <slot />
    <OrielHookSlot name="footer" />
</template>
```

A point's name is the PHP hook's value with a dash for the dot, such as `content-start`. Replacing a shell slot drops the hooks drawn in its default content, so mount those points yourself.

`useOrielNavigation()` reads the same navigation data, and the breadcrumb trail, for a sidebar of your own.

Docs: https://oriel.mintlify.site/pages/shell and https://oriel.mintlify.site/advanced/render-hooks
