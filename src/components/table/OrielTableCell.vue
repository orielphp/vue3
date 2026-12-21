<script setup lang="ts">
import { cellBag } from "@/lib/cellBag";
import { isBlank } from "@/lib/entryDisplay";
import type { FunctionalComponent } from "vue";
import { computed, h, inject } from "vue";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import OrielTableColorCell from "@/components/table/OrielTableColorCell.vue";
import OrielTableTextBody from "@/components/table/OrielTableTextBody.vue";
import { useOrielClipboard } from "@/composables/orielClipboard";
import { orielStackedKey } from "@/composables/orielStacked";
import { useOrielRelativeTime } from "@/composables/orielRelativeTime";
import { textColor } from "@/lib/colorVariant";
import { iconSizeClass, imageLengthStyle, limitWords, overlapClass, ringClass } from "@/lib/displayTuners";
import { resolveIcon } from "@/lib/iconRegistry";
import { isDev, type OrielNode } from "@/protocol";

// The subset of a column a cell reads: the display type and the column-wide static decoration.
// Per-record decoration arrives on the structured cell value and takes precedence.
interface CellColumn {
    key: string;
    label?: string;
    /** v5's TextColumn placeholder, drawn muted in a blank cell. */
    placeholder?: string;
    type?: string;
    align?: string;
    wrap?: boolean;
    limit?: number;
    badge?: boolean;
    color?: string;
    tooltip?: string;
    circular?: boolean;
    /** v5's square(): with no width set, the width is the height. */
    square?: boolean;
    size?: string;
    // The two axes of an image whose width and height differ, as CSS lengths; `size` is the shape
    // both share.
    imageWidth?: string;
    imageHeight?: string;
    /** An image entry's cell, which takes v5's ImageEntry default size rather than the column's. */
    entry?: boolean;
    // The author's raw bag for each <img>, bound after the renderer's own attributes so the
    // author's key wins, as the bag rule has it.
    extraImgAttributes?: Record<string, unknown>;
    copyable?: boolean;
    copyMessage?: string;
    // The text tuners, all column-wide statics; `icon` and `iconColor` can also arrive per record
    // on a structured cell.
    weight?: string;
    icon?: string;
    iconPosition?: string;
    iconColor?: string;
    words?: number;
    // The stacked-image statics. `stacked` says the server will send an image list; overlap and
    // ring are what the renderer draws.
    stacked?: boolean;
    overlap?: number;
    ring?: number;
    /** A custom column's registry key: the application component that draws the cell. */
    component?: string;
}

const props = defineProps<{
    column: CellColumn;
    value: unknown;
    /** The row's key, handed to a custom column's component. */
    rowKey?: string;
    // The clipboard chrome, from the table's string resolver. Absent on a table with no copyable
    // column, so the fallbacks below are the tolerance path.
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

const structured = computed<Record<string, unknown> | null>(() => (isRecord(props.value) ? props.value : null));
// The row's own bag when a closure read the record, else the column's.
const imageBag = computed(() => cellBag(props.value, "extraImgAttributes", props.column.extraImgAttributes));

// The cell's state stays blank on the wire, so a sort or an export never reads the placeholder.
const placeholderShown = computed(() => props.column.placeholder !== undefined && isBlank(props.value));

// The column type drives the renderer; an unknown type falls back to text with a development
// warning.
const kind = computed<"text" | "icon" | "image" | "color" | "custom">(() => {
    const type = props.column.type ?? "text";

    if (type === "icon" || type === "image" || type === "text" || type === "color" || type === "custom") {
        return type;
    }

    if (isDev()) {
        console.warn(`[oriel] Unknown column type "${type}" for "${props.column.key}"; rendering as text.`);
    }

    return "text";
});


/**
 * The second markup prop, after the code entry's, and the only `v-html` in the table slice (the third site is the markdown editor's server preview). What arrives
 * has been through `RichContentRenderer`, whose allow-list drops every script, iframe and event
 * handler and whose class filter leaves only the four alignment tokens. The client adds no
 * sanitisation and must not be relied on for any, which is why this is the one call site and the
 * cell carries no other key.
 *
 * Distinguished from a code entry's `{code, html}` pair by the absence of `code`, which renders
 * through its own component.
 */
const richHtml = computed<string | undefined>(() => {
    const cell = structured.value;

    if (cell === null || typeof cell.html !== "string" || cell.code !== undefined) {
        return undefined;
    }

    return cell.html;
});


const rawText = computed<string>(() => {
    const source = structured.value ? structured.value.value : props.value;

    return source === null || source === undefined ? "" : String(source);
});

/**
 * The server's phrase on first paint, a live client phrase from mount onward. Without `since`
 * (every ordinary cell) this is rawText and no timer is installed.
 */
const phrase = useOrielRelativeTime(() => asString(structured.value?.since), () => rawText.value);

// limit() truncates in the renderer so the full value stays on the wire for the tooltip and
// sorting; words() applies the same to whole words, and core forbids declaring both.
const text = computed<string>(() => {
    const limit = props.column.limit;
    const value = limitWords(phrase.value, props.column.words);

    if (typeof limit === "number" && limit > 0 && value.length > limit) {
        return `${value.slice(0, limit)}…`;
    }

    return value;
});

const color = computed<string | undefined>(() => asString(structured.value?.color) ?? props.column.color);
const isBadge = computed<boolean>(() => structured.value?.badge === true || props.column.badge === true);
const tooltip = computed<string | undefined>(() => asString(structured.value?.tooltip) ?? props.column.tooltip);
const textClass = computed<string>(() => textColor(color.value, "column"));

// The affix icon follows color's per-record-over-column precedence, its colour independent of the
// text's: a gray mail glyph beside default-coloured text is the common case.
const affixIcon = computed<string | undefined>(() => asString(structured.value?.icon) ?? props.column.icon);
const affixIconColor = computed<string | undefined>(
    () => asString(structured.value?.iconColor) ?? props.column.iconColor,
);


const copyable = computed<boolean>(() => props.column.copyable === true);

const copyLabelTemplate = computed<string>(() => props.copyLabel ?? "Copy :label");
const copyFailedText = computed<string>(() => props.copyFailedLabel ?? "Could not copy to the clipboard.");

/**
 * Leads the trigger's accessible name, visually hidden, so the name names what gets copied (the
 * visible text is often truncated) and still holds the visible text (WCAG 2.5.3).
 */
const copyTriggerLabel = computed<string>(() =>
    copyLabelTemplate.value.replace(":label", props.column.label ?? props.column.key),
);

// The raw value, never `text`: a copy button that copied the ellipsis would lose what truncation
// keeps available.
const clipboard = useOrielClipboard({
    value: () => rawText.value,
    message: () => props.column.copyMessage,
    failedLabel: () => copyFailedText.value,
});

/**
 * A copy button can sit inside a row anchor, so the click is stopped and defaulted: stopping
 * propagation alone still lets the browser follow the enclosing href.
 */
async function onCopy(event: MouseEvent): Promise<void> {
    event.preventDefault();
    event.stopPropagation();

    await clipboard.copy();
}

const bodyProps = computed(() => ({
    text: text.value,
    textClass: textClass.value,
    // Around and beside a state only, as v5's: a blank cell draws no pill and no icon.
    badge: isBadge.value && text.value !== "",
    color: color.value,
    weight: props.column.weight,
    size: props.column.size,
    icon: text.value === "" ? undefined : affixIcon.value,
    iconPosition: props.column.iconPosition,
    iconColor: affixIconColor.value,
}));


const iconComponent = computed(() => (structured.value ? resolveIcon(asString(structured.value.icon) ?? "") : null));
const iconColorClass = computed<string>(() => textColor(asString(structured.value?.color), "icon column"));
const iconLabel = computed<string>(() => (structured.value ? String(structured.value.label ?? "") : ""));


const imageSrc = computed<string | undefined>(() => asString(structured.value?.value));
const imageAlt = computed<string>(() => (structured.value ? String(structured.value.alt ?? "") : ""));
// The size is a CSS length on a style rather than a class token, so every size v5 allows draws as
// declared. The class list keeps only shape concerns.
const imageClass = computed<string[]>(() => [
    "object-cover",
    props.column.circular ? "rounded-full" : "rounded-md",
]);

// A table's thumbnails mostly sit below the fold, so they load lazily; an entry's image may be the
// page's largest paint, so it stays eager. Only a table provides the stacked flag. The author's bag
// is bound after, so it can make either eager or give it fetchpriority.
const imageLoading = inject(orielStackedKey, undefined) === undefined ? undefined : "lazy";

const imageStyle = computed(() =>
    imageLengthStyle(
        props.column.size,
        props.column.stacked === true,
        { width: props.column.imageWidth, height: props.column.imageHeight },
        props.column.circular === true || props.column.square === true,
        props.column.entry === true,
    ),
);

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
 * The ring rides each image and the overflow pill, which is the last sibling in the same
 * overlapping row and must be separated from the avatar it covers the same way.
 */
const stackImageClass = computed<string[]>(() => [...imageClass.value, ringClass(props.column.ring)]);

const overflowClass = computed<string[]>(() => [
    ...imageClass.value.filter((entry) => entry !== "object-cover"),
    ringClass(props.column.ring),
    // `text-foreground` rather than `text-muted-foreground`: the muted pair is #737373 on #f5f5f5,
    // 4.34:1, which fails the 4.5 threshold the axe gate enforces.
    "inline-flex items-center justify-center bg-muted text-xs font-medium text-foreground",
]);

/**
 * The tooltip over an icon, colour or image cell, in the same focusable span the text cell
 * uses. A copyable swatch is already a button, so its trigger stays out of the tab order
 * rather than adding a second stop; reaching the swatch button's own focus needs the colour
 * cell to become the trigger.
 */
const visualCell = computed<boolean>(
    () => kind.value === "icon" || kind.value === "color" || kind.value === "custom" || (kind.value === "image" && (stackedImages.value.length > 0 || imageSrc.value !== undefined)),
);

// An empty colour draws nothing, so it gets no focus stop either.
const visualTooltip = computed<string | undefined>(() => (kind.value === "color" && !structured.value?.value ? undefined : tooltip.value));

const VisualTooltip: FunctionalComponent<{ text?: string; focusable: boolean }> = (tip, { slots }) =>
    tip.text === undefined
        ? slots.default?.()
        : h(TooltipProvider, null, () =>
              h(Tooltip, null, () => [
                  h(
                      TooltipTrigger,
                      {
                          as: "span",
                          tabindex: tip.focusable ? 0 : undefined,
                          class: "inline-flex rounded-sm align-middle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                          "data-slot": "table-cell-tooltip",
                      },
                      slots.default,
                  ),
                  h(TooltipContent, null, () => tip.text),
              ]),
          );

// The component is looked up as a Custom node's is, so an unregistered name fails the same loud
// way. The per record props go first so the state and the key, which core refuses as prop names,
// always win.
const customNode = computed<OrielNode>(() => ({
    type: props.column.component ?? "",
    props: {
        ...(isRecord(structured.value?.props) ? structured.value.props : {}),
        value: structured.value?.value,
        rowKey: props.rowKey,
    },
}));

const iconSizeClasses = computed(() => iconSizeClass(props.column.size ?? "md"));
</script>

<template>
    <span v-if="placeholderShown" class="text-foreground/75" data-slot="table-cell-placeholder">{{ column.placeholder }}</span>

    <VisualTooltip v-else-if="visualCell" :text="visualTooltip" :focusable="!(kind === 'color' && copyable)">
        <!--
          Icon cell: the icon is decorative and the label is announced through an sr-only span, so a
          screen reader hears the state whatever the icon library's aria defaults.
        -->
        <template v-if="kind === 'icon'">
            <component :is="iconComponent" v-if="iconComponent" :class="['inline-block align-middle', iconSizeClasses, iconColorClass]" aria-hidden="true" />
            <span class="sr-only">{{ iconLabel }}</span>
        </template>

        <OrielNodeRenderer v-else-if="kind === 'custom'" :node="customNode" />

        <OrielTableColorCell
            v-else-if="kind === 'color'"
            :cell="value"
            :copyable="column.copyable === true"
            :copy-message="column.copyMessage"
            :copy-label="copyLabelTemplate"
            :copy-failed-label="copyFailedText"
        />

        <!--
          Stacked images: later images paint over earlier ones by DOM order alone, no z-index or
          reversal, as v5 draws. The overflow pill is the last sibling in the same row, so it
          inherits the overlap and the ring.
        -->
        <div v-else-if="kind === 'image' && stackedImages.length > 0" :class="stackClass" data-slot="table-image-stack">
            <img
                v-for="(image, index) in stackedImages"
                :key="index"
                :src="image.src"
                :alt="image.alt"
                :class="stackImageClass"
                :style="imageStyle"
                :loading="imageLoading"
                decoding="async"
                v-bind="imageBag"
            >
            <span v-if="overflow > 0" :class="overflowClass" :style="imageStyle" data-slot="table-image-stack-overflow">+{{ overflow }}</span>
        </div>

        <img v-else :src="imageSrc" :alt="imageAlt" :class="imageClass" :style="imageStyle" :loading="imageLoading" decoding="async" v-bind="imageBag">
    </VisualTooltip>

    <!--
      Rich content, sanitised on the server (see richHtml above). It renders before the tooltip
      and copy branches because a document is not a scalar; core emits no decoration beside
      `html`.
    -->
    <!-- eslint-disable-next-line vue/no-v-html -->
    <div v-else-if="richHtml !== undefined" class="oriel-prose" v-html="richHtml" />

    <!--
      Text cell. The tooltip is a real reka tooltip rather than the native `title`, which is
      invisible to the keyboard and inconsistently announced; this trigger is focusable and wired
      by aria-describedby.

      The trigger is a span, never a button, because a cell's text may sit inside a row anchor and
      a button inside an <a> is invalid. When the cell is also copyable, the trigger becomes that
      button instead of nesting one, so the cell keeps one focus stop.

      TooltipProvider sits at the cell rather than the table root: the same cell renders in the
      headed table, in columns-layout mode and inside an infolist entry, and only a provider it
      carries is present in all three.
    -->
    <TooltipProvider v-else-if="tooltip !== undefined">
        <Tooltip>
            <TooltipTrigger
                :as="copyable ? 'button' : 'span'"
                :type="copyable ? 'button' : undefined"
                :tabindex="copyable ? undefined : 0"
                :class="[
                    'rounded-sm text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                    copyable ? 'cursor-pointer' : undefined,
                ]"
                data-slot="table-cell-tooltip"
                v-on="copyable ? { click: onCopy } : {}"
            >
                <span v-if="copyable" class="sr-only">{{ `${copyTriggerLabel}, ` }}</span>
                <OrielTableTextBody v-bind="bodyProps" />
            </TooltipTrigger>
            <TooltipContent>{{ tooltip }}</TooltipContent>
        </Tooltip>
    </TooltipProvider>

    <!--
      A real <button>: focusability and Enter and Space activation come from the platform, where
      v5 uses a div with a handler.
    -->
    <button
        v-else-if="copyable"
        type="button"
        class="cursor-pointer rounded-sm text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        data-slot="table-cell-copy"
        @click="onCopy"
    >
        <span class="sr-only">{{ `${copyTriggerLabel}, ` }}</span>
        <OrielTableTextBody v-bind="bodyProps" />
    </button>

    <OrielTableTextBody v-else v-bind="bodyProps" />
</template>
