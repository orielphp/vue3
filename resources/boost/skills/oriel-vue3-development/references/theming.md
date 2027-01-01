# Theming and restyling

Components read CSS custom properties: the shadcn tokens such as `--primary`, `--destructive`, `--card` and `--radius`, plus the `--success`, `--warning` and `--info` colors Oriel adds, each with a `-foreground` pair. Set them on `:root` and `.dark`.

A color of your own is `--color-<name>` and `--color-<name>-foreground` on `:root`, then `color('<name>')` in PHP.

A wrapper that redefines a token themes what is drawn inside it. Overlays leave the wrapper unless `teleportTo` points back into it.

## Restyling one part

An unlayered rule in your stylesheet wins over Oriel's utilities without `!important`. Select by `data-slot`.

```css
[data-slot="card"] {
    border-radius: 0.5rem;
}
```

Common hooks: `data-slot="table"`, `data-slot="table-row"`, `data-slot="table-cell"`, `data-slot="card"`, `data-slot="dialog-content"`, `data-slot="sheet-content"`, `data-slot="field"`, `data-slot="field-label"`, `data-slot="badge"`, `data-slot="button"`, `data-slot="sidebar"` and `data-slot="shell-header"`.

A pinned table column paints the surface it sits on, so the cells behind it do not show through. Where a table sits on a surface of your own, set `--oriel-sticky-surface` on that container.

To style one instance, add an attribute in PHP with `extraAttributes()` and select it.

Docs: https://oriel.mintlify.site/advanced/theming and https://oriel.mintlify.site/advanced/extra-attributes
