import { Calendar, Check, ChevronsUpDown, CircleAlert, CircleCheck, CircleX, Hash, Info, Mail, OctagonX, TriangleAlert, Type } from "@lucide/vue";
import type { Component } from "vue";
import { isDev } from "@/protocol";

/**
 * The curated lucide icon registry (ADR-0024 D3). The wire carries an icon by
 * name and the renderer resolves it through this explicit name-to-component map,
 * built from named single-icon imports so the bundler tree-shakes to only the
 * icons actually registered. This is the explicit-over-dynamic choice Lucide's
 * own docs recommend over a namespace import resolved by name, which would pull
 * the entire icon set into the bundle.
 *
 * The starter set covers the boolean IconColumn defaults (circle-check for true,
 * circle-x for false, and circle-alert for a common by-state warning). A host
 * extends it with registerIcons(); an unknown name resolves to null, so the
 * renderer renders nothing and warns in development, the ADR-0002 tolerant
 * runtime applied to icons.
 */
const registry: Record<string, Component> = {
    "circle-check": CircleCheck,
    "circle-x": CircleX,
    "circle-alert": CircleAlert,
    // The three the notification statuses imply (ADR-0035 N1c), matching the
    // glyphs the vendored toaster already renders per status, so an icon()'d or
    // recoloured toast looks like the ones beside it rather than like a
    // different design.
    "triangle-alert": TriangleAlert,
    "octagon-x": OctagonX,
    info: Info,
    // The wizard's completed-step marker (ADR-0041 W1). It is the one glyph a
    // completedIcon() almost always names, and the wizard already imports the
    // same component directly for its own default, so registering the name costs
    // the bundle nothing and stops the commonest completedIcon from warning.
    check: Check,
    // The commonest text-affix glyph there is (ADR-0049): an email column with
    // icon('mail') is the canonical example of the tuner, in v5's own docs and
    // in the fixture, so leaving it unregistered would make the headline case
    // of a new feature warn and render nothing.
    mail: Mail,
    // The query builder's constraint families (ADR-0054 D1, 2026-08-08). v5
    // gives every constraint family a default Heroicon and renders it in the
    // picker; Oriel's `Constraint::icon()` stays opt-in with no server default
    // (ADR-0054 D3, on the ADR-0024 D3 no-churn reading), so these exist to give
    // an author NAMES to opt in with rather than to be applied automatically.
    //
    // Mapped from v5's own glyphs rather than invented: Variable → hash,
    // Calendar → calendar, ChevronUpDown → chevrons-up-down, Language → type
    // (lucide has no language glyph, and `type` is what a text field reads as).
    // v5's boolean CheckCircle is already registered above as `circle-check`, so
    // the five families cost FOUR new entries, not five — the fifth was already
    // here for the boolean IconColumn and is reused rather than duplicated under
    // a second name.
    type: Type,
    hash: Hash,
    calendar: Calendar,
    "chevrons-up-down": ChevronsUpDown,
};

/**
 * Registers additional lucide (or any) components by wire name, following the
 * same explicit-map pattern. A host imports the single icons it needs and adds
 * them here; later registrations override earlier ones for the same name.
 */
export function registerIcons(icons: Record<string, Component>): void {
    Object.assign(registry, icons);
}

/**
 * Resolves an icon name to its component, or null when the name is not
 * registered (rendering nothing, with a development warning).
 */
export function resolveIcon(name: string): Component | null {
    const icon = registry[name];

    if (icon !== undefined) {
        return icon;
    }

    if (isDev()) {
        console.warn(`[oriel] Unknown icon "${name}"; rendering nothing. Register it with registerIcons().`);
    }

    return null;
}
