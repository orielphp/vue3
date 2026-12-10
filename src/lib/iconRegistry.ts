import {
    ArrowUpDown,
    Calendar,
    Check,
    ChevronsUpDown,
    CircleAlert,
    CircleCheck,
    CircleQuestionMark,
    CircleX,
    Columns3,
    Copy,
    Eye,
    Funnel,
    Hash,
    Inbox,
    Info,
    Layers,
    ListFilter,
    Mail,
    OctagonX,
    Plus,
    SlidersHorizontal,
    SquarePen,
    Trash2,
    TrendingDown,
    TrendingUp,
    TriangleAlert,
    Type,
    Undo2,
    Upload,
    Waypoints,
    X,
} from "@lucide/vue";
import type { Component } from "vue";
import { isDev } from "@/protocol";

/**
 * The curated lucide icon registry. The wire carries an icon by name and the renderer resolves it
 * through this explicit map of single-icon imports, so the bundler tree-shakes to the registered
 * icons; a namespace import resolved by name would pull in the whole set.
 *
 * An unknown name resolves to null, rendering nothing with a development warning, so a glyph is
 * registered here when a shipped default resolves it or when it is the obvious first name for a
 * feature. A host extends the set with registerIcons().
 */
const registry: Record<string, Component> = {
    "circle-check": CircleCheck,
    "circle-x": CircleX,
    "circle-alert": CircleAlert,
    // The three the notification statuses imply, matching the vendored toaster's own glyphs per
    // status.
    "triangle-alert": TriangleAlert,
    "octagon-x": OctagonX,
    info: Info,
    // The wizard's completed-step marker, the glyph a completedIcon() almost always names. The
    // wizard already imports it, so the name costs nothing.
    check: Check,
    // The canonical text-affix glyph (icon('mail') on an email column).
    mail: Mail,
    // The hint family's glyph: a help icon beside a label.
    "circle-question-mark": CircleQuestionMark,
    // A stat's description icon: the direction of a trend.
    "trending-up": TrendingUp,
    "trending-down": TrendingDown,
    // The query builder's constraint families. v5 applies a default icon per family; Oriel's
    // `Constraint::icon()` is opt-in, so these are names to opt in with. Mapped from v5's glyphs:
    // Variable to hash, Calendar to calendar, ChevronUpDown to chevrons-up-down, Language to type
    // (lucide has no language glyph). v5's boolean CheckCircle is `circle-check` above.
    type: Type,
    hash: Hash,
    calendar: Calendar,
    "chevrons-up-down": ChevronsUpDown,
    // The relationship constraint, not mapped from v5: its ArrowsPointingOut reads as a resize
    // control, and `waypoints` reads as a relation. Without an icon the relationship row read as a
    // section heading beside its illustrated siblings.
    waypoints: Waypoints,
    // The reorder toggle's default idle glyph, v5's ArrowsUpDown; the toolbar resolves it itself.
    // Its active partner is `check`.
    "arrow-up-down": ArrowUpDown,
    // The empty state's obvious glyph. emptyStateIcon() has no server default (v5's fallback X
    // says nothing about the table), so an author names one.
    inbox: Inbox,
    // The column manager trigger's default glyph, and `columns-3`, the documented swap.
    "sliders-horizontal": SlidersHorizontal,
    "columns-3": Columns3,
    // The filters trigger's default glyph, and `funnel`, v5's own glyph for it.
    "list-filter": ListFilter,
    funnel: Funnel,
    // The confirmation glyphs of v5's built in actions: delete and force delete, restore, and
    // detach and dissociate (ADR-0163).
    "trash-2": Trash2,
    "undo-2": Undo2,
    x: X,
    // The trigger glyphs of v5's built in actions (ADR-0163 amendment 4): view's Eye, edit's
    // PencilSquare, replicate's Square2Stack, create's Plus and import's ArrowUpTray in a menu.
    eye: Eye,
    "square-pen": SquarePen,
    copy: Copy,
    plus: Plus,
    upload: Upload,
    // A related records page's default glyph in a record's sub navigation, v5's RectangleStack.
    layers: Layers,
};

/**
 * Registers additional lucide (or any) components by wire name, following the
 * same explicit-map pattern. A host imports the single icons it needs and adds
 * them here; later registrations override earlier ones for the same name.
 */
export function registerIcons(icons: Record<string, Component>): void {
    Object.assign(registry, icons);
}

/** The component a name is registered to, without the unknown-name warning resolveIcon() gives. */
export function findIcon(name: string): Component | undefined {
    return Object.hasOwn(registry, name) ? registry[name] : undefined;
}

export function resolveIcon(name: string): Component | null {
    // Own names only: a record's icon name must not reach Object.prototype's members.
    if (Object.hasOwn(registry, name)) {
        return registry[name]!;
    }

    if (isDev()) {
        console.warn(`[oriel] Unknown icon "${name}"; rendering nothing. Register it with registerIcons().`);
    }

    return null;
}
