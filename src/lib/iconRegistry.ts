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
    Funnel,
    Hash,
    Inbox,
    Info,
    ListFilter,
    Mail,
    OctagonX,
    SlidersHorizontal,
    TrendingDown,
    TrendingUp,
    TriangleAlert,
    Type,
    Waypoints,
} from "@lucide/vue";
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
    // A stat's description icon (ADR-0059 D5). The direction of a trend is what
    // a descriptionIcon() almost always says, and it is the glyph v5's own
    // documentation reaches for in the first stats-overview example it shows,
    // so leaving the pair unregistered would make the headline case warn and
    // render nothing.
    // The hint family's headline glyph (ADR-0081). A help icon beside a label is
    // the ONE extra-content position the live consumer actually uses, in all 21
    // of its labelled field templates, so leaving it unregistered would make the
    // headline case of a new feature warn and render nothing -- the same reason
    // `mail` and the trend pair are here.
    "circle-question-mark": CircleQuestionMark,
    "trending-up": TrendingUp,
    "trending-down": TrendingDown,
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
    // The relationship family (ADR-0054 slice 2), and the one glyph in this
    // block NOT mapped from v5's own. v5 defaults RelationshipConstraint to
    // Heroicon ArrowsPointingOut, which is the four-corner "expand" glyph and
    // says nothing about a relation; ported straight it would read as a resize
    // control sitting under a list of attributes. `waypoints` is lucide's
    // connected-nodes glyph, which is what the thing IS — the same
    // reads-as-what-it-is reasoning that put Language on `type` above.
    //
    // This entry is also the D3 verdict, taken ON THE SCREENSHOT as the
    // decide-by-looking protocol asks. Built with no icon first, the picker put
    // "Tasks" alone at the LABEL column while every sibling's label sat one
    // slot right of its glyph, so the only unillustrated row read as a section
    // HEADING rather than as a choice. The icon is alignment before it is
    // decoration.
    waypoints: Waypoints,
    // The reorder toggle's own default idle glyph (ADR-0071 D2's amendment),
    // v5's `Heroicon::ArrowsUpDown` in lucide's spelling. Unlike every entry
    // above this one is not an opt-in NAME for an author: the toolbar resolves
    // it itself, so leaving it out would make the shipped default warn and draw
    // nothing. Its active-state partner, `check`, is already registered above
    // for the wizard and is reused rather than duplicated.
    "arrow-up-down": ArrowUpDown,
    // The empty state's glyph (ADR-0082), and it is here on the same criterion
    // as `mail` and the trend pair rather than as a convenience. Oriel gives
    // emptyStateIcon() no server default at all, deliberately: v5 falls back to
    // an outlined X that nobody chose, which says nothing about the table it
    // sits over. So the FIRST thing an author who wants one reaches for is a
    // glyph name, and every obvious candidate was unregistered, which means the
    // headline case of the member would have warned and drawn nothing. `inbox`
    // is the one an empty list reads as; anything else an app wants still goes
    // through registerIcons(), which is what the curation is for.
    inbox: Inbox,
    // The column manager trigger's own default and the one glyph an author
    // swapping it reaches for first (ADR-0082), registered on the criterion the
    // entries above use rather than as a convenience: the trigger resolves
    // `sliders-horizontal` itself, so leaving the name out would make the
    // DEFAULT unnameable, and `columns-3` is what the documented swap uses, so
    // leaving it out would make the headline case of a new member warn and draw
    // nothing.
    "sliders-horizontal": SlidersHorizontal,
    "columns-3": Columns3,
    // The filters trigger's own default and v5's own glyph for it
    // (`Heroicon::Funnel`), registered on the same criterion as the pair above
    // (ADR-0094): the trigger resolves `list-filter` itself, so leaving it out
    // would make the DEFAULT unnameable, and `funnel` is what an author porting
    // a v5 table reaches for first.
    "list-filter": ListFilter,
    funnel: Funnel,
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
