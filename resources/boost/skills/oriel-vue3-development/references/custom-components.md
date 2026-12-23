# Custom components, fields and columns

PHP names a `vendor:name` type (`Custom`, `CustomField` or `CustomColumn`) and the registry maps it to a Vue component. A type without a colon belongs to Oriel.

## Registering

Install app wide with `createOriel({ components: { 'acme:stat-card': StatCard } })`. A modal resolves the same registry. For one tree, build a registry with `createDefaultRegistry()` at module scope and pass it as the `registry` prop of `OrielPage` or `OrielRenderer`. Registering a core key such as `section` replaces the core component.

A package ships an `OrielPlugin` object that the app lists in `createOriel()`'s `plugins`.

## Props and slots

- Declare every prop with `defineProps`. An undeclared prop is dropped without a warning.
- A node's children arrive in the default slot and each named slot under its name.
- Set the static `orielReceivesNode` flag to also receive the whole node as `node`.
- Props are data. Render them as text.

## Fields

A field component receives `name` and binds through `useOrielField()`, so it submits, validates and shows errors like a core field.

```ts
import { useOrielField } from '@orielphp/vue3';

const { model, error, blurred } = useOrielField<number>(() => props.name, 0);
```

Bind the control to `model`, show `error`, and call `blurred()` when the reader leaves it, so that `live()` and `savesOnChange()` work.

## Columns

A `CustomColumn` component receives the cell state as `value`, the row key as `rowKey`, and the column's `props()`.

Docs: https://oriel.mintlify.site/advanced/extending, https://oriel.mintlify.site/tables/columns/custom and https://oriel.mintlify.site/advanced/packages
