<script setup lang="ts">
import { computed } from "vue";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import OrielTableColorCell from "@/components/table/OrielTableColorCell.vue";
import OrielTableTextBody from "@/components/table/OrielTableTextBody.vue";
import { useOrielClipboard } from "@/composables/orielClipboard";
import { useOrielRelativeTime } from "@/composables/orielRelativeTime";
import { textColor } from "@/lib/colorVariant";
import { iconSizeClass, imageLengthStyle, limitWords, overlapClass, ringClass } from "@/lib/displayTuners";
import { resolveIcon } from "@/lib/iconRegistry";
import { isDev } from "@/protocol";

// The subset of a column definition a cell reads: the display type and the
// column-wide static decoration (ADR-0024 D2). Per-record decoration arrives on
// the structured cell value instead and takes precedence over the column.
interface CellColumn {
    key: string;
    label?: string;
    type?: string;
    align?: string;
    wrap?: boolean;
    limit?: number;
    badge?: boolean;
    color?: string;
    tooltip?: string;
    circular?: boolean;
    size?: string;
    // ADR-0034 C1b: click-to-copy on a colour swatch, generalised to a text
    // cell by ADR-0049.
    copyable?: boolean;
    copyMessage?: string;
    // The ADR-0049 text tuners. All column-wide statics; `icon` and `iconColor`
    // are the two a structured cell can also carry per record.
    weight?: string;
    icon?: string;
    iconPosition?: string;
    iconColor?: string;
    words?: number;
    // The ADR-0049 stacked-image statics. `stacked` only says the server WILL
    // send an image list; the overlap and ring are what the renderer draws.
    stacked?: boolean;
    overlap?: number;
    ring?: number;
}

const props = defineProps<{
    column: CellColumn;
    value: unknown;
    // The clipboard chrome, threaded from the table's one string resolver. Absent
    // on every table that declares no copyable column, so the fallbacks below are
    // the ADR-0002 tolerance path rather than a normal one.
    copyLabel?: string;
    copyFailedLabel?: string;
}>();

// inheritAttrs off so nothing leaks onto the DOM; the cell owns its markup.
defineOptions({ inheritAttrs: false });

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function asString(value: unknown): string | undefined {
    return typeof value === "string" ? value : undefined;
}

// A structured cell is an object (ADR-0024 D2); a scalar cell is anything else.
const structured = computed<Record<string, unknown> | null>(() => (isRecord(props.value) ? props.value : null));

// The column type drives the renderer; an unknown type falls back to text with a
// development warning (ADR-0024 D6, extending the ADR-0002 tolerant runtime).
const kind = computed<"text" | "icon" | "image" | "color">(() => {
    const type = props.column.type ?? "text";

    if (type === "icon" || type === "image" || type === "text" || type === "color") {
        return type;
    }

    if (isDev()) {
        console.warn(`[oriel] Unknown column type "${type}" for "${props.column.key}"; rendering as text.`);
    }

    return "text";
});

// ---- rich content (ADR-0057 D5) ----

/**
 * The SECOND markup prop in the protocol, after ADR-0053's code entry, and the
 * only other place this renderer uses `v-html`.
 *
 * The trust statement is the server's: what arrives here has already been through
 * `RichContentRenderer`, whose allow-list drops every script, iframe and event
 * handler, and whose class filter leaves only the four alignment tokens. The
 * client adds no sanitisation of its own and must not be relied on for any, which
 * is why this branch is the one call site and why the cell carries no other key.
 *
 * Distinguished from a code entry's `{code, html}` pair by the absence of `code`:
 * that one renders through its own component, and conflating them here would let
 * a future code column take this branch.
 */
const richHtml = computed<string | undefined>(() => {
    const cell = structured.value;

    if (cell === null || typeof cell.html !== "string" || cell.code !== undefined) {
        return undefined;
    }

    return cell.html;
});

// ---- text ----

const rawText = computed<string>(() => {
    const source = structured.value ? structured.value.value : props.value;

    return source === null || source === undefined ? "" : String(source);
});

/**
 * ADR-0049 D1: the server's phrase on first paint, a live client phrase from
 * mount onward. Absent `since` (every ordinary cell) this is rawText and no
 * timer is installed at all.
 */
const phrase = useOrielRelativeTime(() => asString(structured.value?.since), () => rawText.value);

// limit() truncates in the renderer (ADR-0024 D4) so the full value stays on the
// wire for the tooltip and honest sorting; words() is the same division applied
// to whole words (ADR-0049), and the core forbids declaring both.
const text = computed<string>(() => {
    const limit = props.column.limit;
    const value = limitWords(phrase.value, props.column.words);

    if (typeof limit === "number" && limit > 0 && value.length > limit) {
        return `${value.slice(0, limit)}…`;
    }

    return value;
});

// A per-record decoration on the structured cell overrides the column-wide one.
const color = computed<string | undefined>(() => asString(structured.value?.color) ?? props.column.color);
const isBadge = computed<boolean>(() => structured.value?.badge === true || props.column.badge === true);
const tooltip = computed<string | undefined>(() => asString(structured.value?.tooltip) ?? props.column.tooltip);
const textClass = computed<string>(() => textColor(color.value, "column"));

// The affix icon follows the same per-record-beats-column precedence `color`
// has, and its colour resolves INDEPENDENTLY of the text colour: a gray mail
// glyph beside default-coloured text is the commonest case there is.
const affixIcon = computed<string | undefined>(() => asString(structured.value?.icon) ?? props.column.icon);
const affixIconColor = computed<string | undefined>(
    () => asString(structured.value?.iconColor) ?? props.column.iconColor,
);
const affixIconClass = computed<string>(() => textColor(affixIconColor.value, "icon"));

// ---- copy ----

const copyable = computed<boolean>(() => props.column.copyable === true);

const copyLabelTemplate = computed<string>(() => props.copyLabel ?? "Copy :label");
const copyFailedText = computed<string>(() => props.copyFailedLabel ?? "Could not copy to the clipboard.");

/**
 * The trigger's accessible name, composed the same way the colour cell composes
 * its own: the cell's visible text is often truncated (and, with words(), is by
 * design), so the COLUMN names what gets copied.
 */
const copyTriggerLabel = computed<string>(() =>
    copyLabelTemplate.value.replace(":label", props.column.label ?? props.column.key),
);

// The RAW value, never `text`: renderer-side truncation exists so the full
// value stays available, and a copy button that copied the ellipsis would give
// that away for nothing.
const clipboard = useOrielClipboard({
    value: () => rawText.value,
    message: () => props.column.copyMessage,
    failedLabel: () => copyFailedText.value,
});

/**
 * A copy button can sit inside a row anchor (ADR-0033 keeps the anchor and the
 * cell content in one element tree), so the click has to be stopped AND
 * defaulted: stopping propagation alone still lets the browser follow the
 * enclosing href.
 */
async function onCopy(event: MouseEvent): Promise<void> {
    event.preventDefault();
    event.stopPropagation();

    await clipboard.copy();
}

const bodyProps = computed(() => ({
    text: text.value,
    textClass: textClass.value,
    badge: isBadge.value,
    color: color.value,
    weight: props.column.weight,
    size: props.column.size,
    icon: affixIcon.value,
    iconPosition: props.column.iconPosition,
    iconClass: affixIconClass.value,
}));

// ---- icon ----

const iconComponent = computed(() => (structured.value ? resolveIcon(asString(structured.value.icon) ?? "") : null));
const iconColorClass = computed<string>(() => textColor(asString(structured.value?.color), "icon column"));
const iconLabel = computed<string>(() => (structured.value ? String(structured.value.label ?? "") : ""));

// ---- image ----

const imageSrc = computed<string | undefined>(() => asString(structured.value?.value));
const imageAlt = computed<string>(() => (structured.value ? String(structured.value.alt ?? "") : ""));
// The size is a CSS LENGTH on a STYLE rather than one of three class tokens.
// The ternary this replaces honoured `sm` and `lg` and drew `size-9` for every
// other value, including v5's own `xs` and `2xl`, with no warning at either end
// — the image half of the five-surface size repair (2026-09-16). The class list
// keeps only the shape concerns.
const imageClass = computed<string[]>(() => [
    "object-cover",
    props.column.circular ? "rounded-full" : "rounded-md",
]);

const imageStyle = computed(() => imageLengthStyle(props.column.size, props.column.stacked === true));

/** One stacked image (ADR-0049): its own src and its own, always-present, alt. */
interface StackedImage {
    src: string;
    alt: string;
}

const stackedImages = computed<StackedImage[]>(() => {
    const images = structured.value?.images;

    if (!Array.isArray(images)) {
        return [];
    }

    return images.flatMap((image) => {
        const src = isRecord(image) ? asString(image.value) : undefined;

        return src === undefined ? [] : [{ src, alt: isRecord(image) ? String(image.alt ?? "") : "" }];
    });
});

/** The "+N" the server computed from limit(); absent when nothing overflowed. */
const overflow = computed<number>(() => {
    const value = structured.value?.overflow;

    return typeof value === "number" && value > 0 ? value : 0;
});

const stackClass = computed<string[]>(() => ["flex items-center", overlapClass(props.column.overlap)]);

/**
 * The ring rides each image AND the overflow pill, because the pill is the last
 * sibling inside the same overlapping row: it has to be separated from the
 * avatar it covers by the same surface-coloured ring the avatars use.
 */
const stackImageClass = computed<string[]>(() => [...imageClass.value, ringClass(props.column.ring)]);

const overflowClass = computed<string[]>(() => [
    ...imageClass.value.filter((entry) => entry !== "object-cover"),
    ringClass(props.column.ring),
    // `text-foreground` rather than `text-muted-foreground`, and it is a FIX
    // rather than a preference (ADR-0082's rule-3 pass). The muted pair is
    // #737373 on #f5f5f5, which is 4.34:1 and fails the 4.5 threshold the axe
    // gate enforces. Nothing caught it because the pill only appears once a
    // stack OVERFLOWS, and no seed in the browser suite had more collaborators
    // than the column's own limit until this record's manager test.
    "inline-flex items-center justify-center bg-muted text-xs font-medium text-foreground",
]);

// The icon's own size, which until 2026-09-16 was the literal `size-4` below and
// read the declared prop nowhere at all.
const iconSizeClasses = computed(() => iconSizeClass(props.column.size ?? "md"));
</script>

<template>
    <!-- Icon cell: the icon is decorative and the label is announced via an
         sr-only span, so a screen reader hears the state and the axe gate stays
         green regardless of the icon library's own aria defaults (ADR-0024 D5). -->
    <template v-if="kind === 'icon'">
        <component :is="iconComponent" v-if="iconComponent" :class="['inline-block align-middle', iconSizeClasses, iconColorClass]" aria-hidden="true" />
        <span class="sr-only">{{ iconLabel }}</span>
    </template>

    <!-- Colour cell: the swatch, its ring, and its accessible name (ADR-0034 C1). -->
    <OrielTableColorCell
        v-else-if="kind === 'color'"
        :cell="value"
        :copyable="column.copyable === true"
        :copy-message="column.copyMessage"
        :copy-label="copyLabelTemplate"
        :copy-failed-label="copyFailedText"
    />

    <!-- Stacked images (ADR-0049): later images paint over earlier ones by DOM
         order alone, with no z-index and no reversal, which is what v5 draws.
         The overflow pill is the LAST sibling in the same flex row, so it
         inherits the overlap and the ring rather than restating them. -->
    <div v-else-if="kind === 'image' && stackedImages.length > 0" :class="stackClass" data-slot="table-image-stack">
        <img
            v-for="(image, index) in stackedImages"
            :key="index"
            :src="image.src"
            :alt="image.alt"
            :class="stackImageClass"
            :style="imageStyle"
        >
        <span v-if="overflow > 0" :class="overflowClass" :style="imageStyle" data-slot="table-image-stack-overflow">+{{ overflow }}</span>
    </div>

    <!-- Image cell: a plain img with a required, always-present alt (ADR-0024 D5). -->
    <img v-else-if="kind === 'image' && imageSrc !== undefined" :src="imageSrc" :alt="imageAlt" :class="imageClass" :style="imageStyle">

    <!--
      Rich content (ADR-0057 D5). Sanitised on the SERVER; see richHtml above for
      the trust statement. It renders before the tooltip and copy branches
      deliberately, because a document is not a scalar: the core emits no
      decoration alongside `html` for the same reason.
    -->
    <!-- eslint-disable-next-line vue/no-v-html -->
    <div v-else-if="richHtml !== undefined" class="oriel-prose" v-html="richHtml" />

    <!--
      Text cell. The tooltip is a real reka tooltip rather than the native
      `title` it replaced (ADR-0049): `title` is invisible to the keyboard and
      announced inconsistently, while this trigger is focusable and the content
      is wired to it by aria-describedby.

      The trigger is a span, never a button, because a cell's text can already
      sit inside a row anchor and a button inside an <a> is invalid. When the
      cell is ALSO copyable the trigger becomes that button instead of nesting
      one inside it, so the cell keeps exactly one focus stop either way.

      TooltipProvider sits here, at the cell, rather than at the table root: the
      same cell renders in the headed table, in columns-layout mode, and inside
      an infolist entry, and only a provider it carries itself is present in all
      three. It is context only, delayDuration 0 from the vendored default, so
      one per tooltipped cell costs nothing but nesting.
    -->
    <TooltipProvider v-else-if="tooltip !== undefined">
        <Tooltip>
            <TooltipTrigger
                :as="copyable ? 'button' : 'span'"
                :type="copyable ? 'button' : undefined"
                :tabindex="copyable ? undefined : 0"
                :aria-label="copyable ? copyTriggerLabel : undefined"
                :class="[
                    'rounded-sm text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                    copyable ? 'cursor-pointer' : undefined,
                ]"
                data-slot="table-cell-tooltip"
                v-on="copyable ? { click: onCopy } : {}"
            >
                <OrielTableTextBody v-bind="bodyProps" />
            </TooltipTrigger>
            <TooltipContent>{{ tooltip }}</TooltipContent>
        </Tooltip>
    </TooltipProvider>

    <!-- A real <button>: focusability and Enter/Space activation come from the
         platform, which is the ADR-0049 correction to v5's div-with-a-handler. -->
    <button
        v-else-if="copyable"
        type="button"
        class="cursor-pointer rounded-sm text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        :aria-label="copyTriggerLabel"
        data-slot="table-cell-copy"
        @click="onCopy"
    >
        <OrielTableTextBody v-bind="bodyProps" />
    </button>

    <OrielTableTextBody v-else v-bind="bodyProps" />
</template>
