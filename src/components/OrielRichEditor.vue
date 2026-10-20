<script setup lang="ts">
import {
    ALargeSmall,
    AlignCenter,
    AlignJustify,
    AlignLeft,
    AlignRight,
    Bold,
    Braces,
    Code,
    Code2,
    ArrowDownToLine,
    ArrowLeftToLine,
    ArrowRightToLine,
    ArrowUpToLine,
    BookOpenText,
    Columns2,
    Eraser,
    Heading1,
    Heading2,
    Heading3,
    Heading4,
    Heading5,
    Heading6,
    Highlighter,
    Italic,
    Link,
    List,
    ListCollapse,
    ListOrdered,
    Minus,
    Palette,
    Paperclip,
    Pilcrow,
    Quote,
    Redo2,
    PanelTop,
    SquareX,
    TableCellsMerge,
    TableCellsSplit,
    TableColumnsSplit,
    TableRowsSplit,
    Strikethrough,
    Subscript,
    Superscript,
    Table,
    Trash2,
    Underline,
    Undo2,
    X,
} from "@lucide/vue";
import type { Component } from "vue";
import { computed, markRaw, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from "vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import OrielEditorToolbar from "@/components/editor/OrielEditorToolbar.vue";
import { Button } from "@/components/ui/button";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import type { OrielNode } from "@/protocol";
import { DEFAULT_ATTACHMENT_MAX_SIZE, DEFAULT_ATTACHMENT_TYPES, refusesAttachmentType } from "@/lib/editorAttachments";
import { useOrielField } from "@/composables/orielForm";
import { isDisplayBeltUri, withoutLinkClass } from "@/lib/richLinkBelt";
import { sendForm } from "@/lib/nonVisit";
import type { MergeTagDependencies, MergeTagItem, SuggestionProps } from "@/lib/richMergeTag";
import { createMergeTag, MERGE_TAG, MERGE_TAG_DRAG_TYPE } from "@/lib/richMergeTag";
import { GRID_BREAKPOINTS, MAX_ALT_LENGTH, MAX_DIMENSION, MAX_GRID_TRACKS } from "@/lib/richContentBelt";
import type { GridBreakpoint } from "@/lib/richContentBelt";
import { createGrid, createLead, createSmall, createTextColor, imageAttributes } from "@/lib/richTail";
import type { TailDependencies, TextColorEntry } from "@/lib/richTail";

/**
 * The rich text editor.
 *
 * The widget is Tiptap, loaded lazily, because this field's semantics are a document model: nested
 * nodes, marks and cell-level table operations, which is why v5's editor is ProseMirror too. It is
 * the heaviest dependency here (about 660 KB raw, 180 KB gzipped), so the import is dynamic and
 * every package is an optional peer: a consumer with no rich field downloads none of it.
 *
 * The state is an HTML string, v5's default: what leaves is `editor.getHTML()`, and nothing
 * converts it on the server, so Oriel needs no PHP document model.
 *
 * Alignment is a class, not an inline style. Tiptap's TextAlign writes `style="text-align: ..."`,
 * and v5 keeps it through sanitization by re-allowing `style` everywhere, which its docs flag as a
 * danger since the sanitizer does not parse CSS. Here the extension renders
 * `class="oriel-align-*"`, the server allows no `style` at all, and `parseHTML` reads the class
 * back so a stored document round-trips.
 *
 * The table toolbar is docked, not floating: v5 puts the eleven cell operations in a bubble menu
 * over the selection. Here they are a second toolbar below the first, shown only while the caret
 * is in a table, so they are one tab stop in document order, visible to axe and measurable, and
 * `@tiptap/extension-bubble-menu` is not needed.
 */
defineOptions({ orielReceivesNode: true });

const props = defineProps<OrielFieldProps & {
    placeholder?: string;
    default?: string;
    toolbarButtons?: string[][];
    fileAttachmentsUrl?: string;
    fileAttachmentsMethod?: string;
    fileAttachmentsAcceptedFileTypes?: string[];
    fileAttachmentsMaxSize?: number;
    /** Tag id to label, as core normalizes v5's list or map. */
    mergeTags?: Record<string, string>;
    activePanel?: string;
    /** Name to label and both shades, shipped only when the toolbar carries the colour tool. */
    textColors?: Record<string, TextColorEntry>;
    customTextColors?: boolean;
    resizableImages?: boolean;
    editableImageAlt?: boolean;
    stickyToolbar?: boolean;
    stickyPanels?: boolean;
    /** A length or a bare custom property; core refuses anything else, because it reaches a style. */
    stickyOffset?: string;
    /**
     * Chrome resolved on the server. The English fallbacks let a hand-built node (a test, a
     * fixture) render named controls.
     */
    translations?: Record<string, string>;
    node?: OrielNode;}>();

const id = useId();

const ICONS: Record<string, Component> = {
    bold: Bold,
    italic: Italic,
    underline: Underline,
    strike: Strikethrough,
    subscript: Subscript,
    superscript: Superscript,
    code: Code,
    link: Link,
    h1: Heading1,
    h2: Heading2,
    h3: Heading3,
    h4: Heading4,
    h5: Heading5,
    h6: Heading6,
    paragraph: Pilcrow,
    textColor: Palette,
    highlight: Highlighter,
    small: ALargeSmall,
    lead: BookOpenText,
    details: ListCollapse,
    grid: Columns2,
    gridDelete: SquareX,
    alignStart: AlignLeft,
    alignCenter: AlignCenter,
    alignEnd: AlignRight,
    alignJustify: AlignJustify,
    blockquote: Quote,
    codeBlock: Code2,
    bulletList: List,
    orderedList: ListOrdered,
    horizontalRule: Minus,
    table: Table,
    attachFiles: Paperclip,
    mergeTags: Braces,
    clearFormatting: Eraser,
    undo: Undo2,
    redo: Redo2,
    // One glyph per operation, so eleven controls in a row can be told apart without hovering.
    tableAddColumnBefore: ArrowLeftToLine,
    tableAddColumnAfter: ArrowRightToLine,
    tableDeleteColumn: TableColumnsSplit,
    tableAddRowBefore: ArrowUpToLine,
    tableAddRowAfter: ArrowDownToLine,
    tableDeleteRow: TableRowsSplit,
    tableMergeCells: TableCellsMerge,
    tableSplitCell: TableCellsSplit,
    tableToggleHeaderRow: PanelTop,
    tableToggleHeaderCell: Table,
    tableDelete: Trash2,
};

const FALLBACKS: Record<string, string> = {
    toolbar: "Formatting",
    tableToolbar: "Table",
    attachment_failed: "That attachment could not be uploaded. Try again.",
    attaching: "Attaching :name",
    wrong_type: "That file type is not accepted.",
    bold: "Bold",
    italic: "Italic",
    underline: "Underline",
    strike: "Strikethrough",
    subscript: "Subscript",
    superscript: "Superscript",
    code: "Inline code",
    link: "Link",
    h1: "Heading 1",
    h2: "Heading 2",
    h3: "Heading 3",
    h4: "Heading 4",
    h5: "Heading 5",
    h6: "Heading 6",
    paragraph: "Paragraph",
    textColor: "Text colour",
    textColorRemove: "Remove colour",
    textColorCustom: "Custom colour",
    highlight: "Highlight",
    small: "Small text",
    lead: "Lead paragraph",
    details: "Collapsible details",
    grid: "Columns",
    gridDelete: "Delete columns",
    gridPreset: "Layout",
    gridPresetPlaceholder: "Choose a layout",
    gridFromBreakpoint: "Side by side from",
    gridColumns: "Number of columns",
    gridAsymmetric: "Two columns of different widths",
    gridStartSpan: "First column width",
    gridEndSpan: "Second column width",
    gridInsert: "Insert columns",
    gridPresetTwo: "Two columns",
    gridPresetThree: "Three columns",
    gridPresetFour: "Four columns",
    gridPresetFive: "Five columns",
    gridPresetTwoStartThird: "Two columns, narrow first (1:2)",
    gridPresetTwoEndThird: "Two columns, narrow last (2:1)",
    gridPresetTwoStartFourth: "Two columns, narrow first (1:3)",
    gridPresetTwoEndFourth: "Two columns, narrow last (3:1)",
    gridBreakpointDefault: "Always",
    gridBreakpointSm: "Small screens",
    gridBreakpointMd: "Medium screens",
    gridBreakpointLg: "Large screens",
    gridBreakpointXl: "Extra large screens",
    gridBreakpoint2xl: "2x large screens",
    imageToolbar: "Image",
    imageAlt: "Alt text",
    imageWidth: "Width in pixels",
    alignStart: "Align left",
    alignCenter: "Align centre",
    alignEnd: "Align right",
    alignJustify: "Justify",
    blockquote: "Quote",
    codeBlock: "Code block",
    bulletList: "Bulleted list",
    orderedList: "Numbered list",
    horizontalRule: "Divider",
    table: "Table",
    attachFiles: "Attach a file",
    mergeTags: "Merge tags",
    closePanel: "Close panel",
    noMergeTagSearchResults: "No merge tag results.",
    clearFormatting: "Clear formatting",
    undo: "Undo",
    redo: "Redo",
    tableAddColumnBefore: "Insert column before",
    tableAddColumnAfter: "Insert column after",
    tableDeleteColumn: "Delete column",
    tableAddRowBefore: "Insert row above",
    tableAddRowAfter: "Insert row below",
    tableDeleteRow: "Delete row",
    tableMergeCells: "Merge cells",
    tableSplitCell: "Split cell",
    tableToggleHeaderRow: "Toggle header row",
    tableToggleHeaderCell: "Toggle header cell",
    tableDelete: "Delete table",
};

function t(key: string): string {
    return props.translations?.[key] ?? FALLBACKS[key] ?? key;
}

const { model, error, errors, validate } = useOrielField<string>(() => props.name, props.default ?? "");

/** The eleven cell operations, fixed as core declares them. */
const TABLE_TOOLS = [
    "tableAddColumnBefore",
    "tableAddColumnAfter",
    "tableDeleteColumn",
    "tableAddRowBefore",
    "tableAddRowAfter",
    "tableDeleteRow",
    "tableMergeCells",
    "tableSplitCell",
    "tableToggleHeaderRow",
    "tableToggleHeaderCell",
    "tableDelete",
];

const hasAttachments = computed(() => typeof props.fileAttachmentsUrl === "string");

const mergeTags = computed<Record<string, string>>(() => props.mergeTags ?? {});
const hasMergeTags = computed(() => Object.keys(mergeTags.value).length > 0);

/**
 * Mirrors RichEditor::defaultToolbarButtons(), including its attachFiles conditional. Absent means
 * the default; an empty array means no toolbar, a real state core serializes.
 */
const groups = computed<string[][]>(() => {
    if (props.toolbarButtons !== undefined) {
        return props.toolbarButtons;
    }

    return [
        ["bold", "italic", "underline", "strike", "subscript", "superscript", "link"],
        ["h2", "h3"],
        ["alignStart", "alignCenter", "alignEnd"],
        ["blockquote", "codeBlock", "bulletList", "orderedList"],
        ["table", ...(hasAttachments.value ? ["attachFiles"] : []), ...(hasMergeTags.value ? ["mergeTags"] : [])],
        ["undo", "redo"],
    ];
});

const buttonLabels = computed<Record<string, string>>(() =>
    Object.fromEntries(
        [...groups.value.flat(), ...TABLE_TOOLS].map((button) => [button, t(button)]),
    ),
);

const canReachTable = computed(() => groups.value.flat().includes("table"));

/** The buttons that open a panel, which report it with aria-expanded and never aria-pressed. */
const expandedButtons = computed<Record<string, boolean> | undefined>(() => {
    const panels: Record<string, boolean> = {
        ...(hasMergeTags.value ? { mergeTags: openPanel.value === "mergeTags" } : {}),
        ...(groups.value.flat().includes("textColor") ? { textColor: openPanel.value === "textColor" } : {}),
        ...(groups.value.flat().includes("grid") ? { grid: openPanel.value === "grid" } : {}),
    };

    return Object.keys(panels).length === 0 ? undefined : panels;
});

const hasPanel = computed(() => (hasMergeTags.value && panelOpen.value) || (hasTextColors.value && openPanel.value === "textColor") || openPanel.value === "grid" || showImagePanel.value);

const surface = ref<HTMLDivElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);

/**
 * Typed structurally rather than imported from Tiptap: every package is an optional peer whose
 * types may be absent, and a hard type import would break that consumer's build, as for EasyMDE in
 * the markdown editor.
 */
interface ChainLike {
    focus(): ChainLike;
    run(): boolean;
    toggleBold(): ChainLike;
    toggleItalic(): ChainLike;
    toggleUnderline(): ChainLike;
    toggleStrike(): ChainLike;
    toggleSubscript(): ChainLike;
    toggleSuperscript(): ChainLike;
    toggleCode(): ChainLike;
    toggleHeading(attributes: { level: number }): ChainLike;
    toggleHighlight(): ChainLike;
    toggleSmall(): ChainLike;
    toggleLead(): ChainLike;
    setTextColor(attributes: { color: string }): ChainLike;
    unsetTextColor(): ChainLike;
    extendMarkRange(name: string): ChainLike;
    insertGrid(options: { columns: number[]; fromBreakpoint: GridBreakpoint }): ChainLike;
    deleteNode(name: string): ChainLike;
    setDetails(): ChainLike;
    unsetDetails(): ChainLike;
    setParagraph(): ChainLike;
    setTextAlign(alignment: string): ChainLike;
    toggleBlockquote(): ChainLike;
    toggleCodeBlock(): ChainLike;
    toggleBulletList(): ChainLike;
    toggleOrderedList(): ChainLike;
    setHorizontalRule(): ChainLike;
    insertTable(options: { rows: number; cols: number; withHeaderRow: boolean }): ChainLike;
    unsetAllMarks(): ChainLike;
    clearNodes(): ChainLike;
    undo(): ChainLike;
    redo(): ChainLike;
    setLink(attributes: { href: string }): ChainLike;
    unsetLink(): ChainLike;
    setImage(attributes: { src: string; alt?: string; id?: string }): ChainLike;
    insertContent(content: unknown): ChainLike;
    addColumnBefore(): ChainLike;
    addColumnAfter(): ChainLike;
    deleteColumn(): ChainLike;
    addRowBefore(): ChainLike;
    addRowAfter(): ChainLike;
    deleteRow(): ChainLike;
    mergeCells(): ChainLike;
    splitCell(): ChainLike;
    toggleHeaderRow(): ChainLike;
    toggleHeaderCell(): ChainLike;
    deleteTable(): ChainLike;
}

interface EditorLike {
    getHTML(): string;
    commands: { setContent(content: string, options?: unknown): boolean; updateAttributes(name: string, attributes: Record<string, unknown>): boolean };
    chain(): ChainLike;
    getAttributes(name: string): Record<string, unknown>;
    isActive(nameOrAttributes: string | Record<string, unknown>, attributes?: Record<string, unknown>): boolean;
    on(event: string, handler: () => void): void;
    destroy(): void;
    setEditable(editable: boolean): void;
    view: { dom: HTMLElement };
    state: { selection: { empty: boolean } };
}

/**
 * shallowRef and markRaw, not ref, and load-bearing: a deep ref wraps the Editor in a reactive
 * Proxy, ProseMirror compares document and state identity by reference, and through a Proxy those
 * comparisons fail, throwing "Applying a mismatched transaction" while toolbar commands do
 * nothing. Tiptap's own Vue binding uses a shallowRef for this reason.
 */
const editor = shallowRef<EditorLike | null>(null);
let unmounted = false;
const inTable = ref(false);
const inGrid = ref(false);
const imageSelected = ref(false);
const imageAlt = ref("");
const imageWidth = ref<number | null>(null);
const currentColor = ref<string | null>(null);
const activeButtons = ref<Record<string, boolean>>({});
/** One docked panel at a time, as v5 shows one: merge tags, text colour or columns. */
type PanelName = "mergeTags" | "textColor" | "grid";

const openPanel = ref<PanelName | null>(props.activePanel === "mergeTags" ? "mergeTags" : null);
const panelOpen = computed(() => openPanel.value === "mergeTags");
const attaching = ref(false);
const attachmentError = ref<string | null>(null);

/**
 * Which toolbar buttons are on for the current selection. Only real toggles appear: undo or a
 * table insert must carry no `aria-pressed`, since "off" would announce a toggle that is not one.
 */
function readActiveState() {
    const instance = editor.value;

    if (instance === null) {
        return;
    }

    const state: Record<string, boolean> = {
        bold: instance.isActive("bold"),
        italic: instance.isActive("italic"),
        underline: instance.isActive("underline"),
        strike: instance.isActive("strike"),
        subscript: instance.isActive("subscript"),
        superscript: instance.isActive("superscript"),
        code: instance.isActive("code"),
        link: instance.isActive("link"),
        h1: instance.isActive("heading", { level: 1 }),
        h2: instance.isActive("heading", { level: 2 }),
        h3: instance.isActive("heading", { level: 3 }),
        h4: instance.isActive("heading", { level: 4 }),
        h5: instance.isActive("heading", { level: 5 }),
        h6: instance.isActive("heading", { level: 6 }),
        paragraph: instance.isActive("paragraph"),
        highlight: instance.isActive("highlight"),
        small: instance.isActive("small"),
        lead: instance.isActive("lead"),
        details: instance.isActive("details"),
        blockquote: instance.isActive("blockquote"),
        codeBlock: instance.isActive("codeBlock"),
        bulletList: instance.isActive("bulletList"),
        orderedList: instance.isActive("orderedList"),
        alignStart: instance.isActive({ textAlign: "start" }),
        alignCenter: instance.isActive({ textAlign: "center" }),
        alignEnd: instance.isActive({ textAlign: "end" }),
        alignJustify: instance.isActive({ textAlign: "justify" }),
    };

    activeButtons.value = state;
    inTable.value = instance.isActive("table");
    inGrid.value = instance.isActive("grid");

    const colour = instance.isActive("textColor") ? instance.getAttributes("textColor")["data-color"] : null;
    currentColor.value = typeof colour === "string" ? colour : null;

    imageSelected.value = instance.isActive("image");

    if (imageSelected.value) {
        const attributes = instance.getAttributes("image");
        imageAlt.value = typeof attributes.alt === "string" ? attributes.alt : "";
        imageWidth.value = typeof attributes.width === "number" ? attributes.width : null;
    }
}

onMounted(async () => {
    if (surface.value === null) {
        return;
    }

    const [core, { StarterKit }, subscript, superscript, textAlign, image, table, highlight, details] = await Promise.all([
        import("@tiptap/core"),
        import("@tiptap/starter-kit"),
        import("@tiptap/extension-subscript"),
        import("@tiptap/extension-superscript"),
        import("@tiptap/extension-text-align"),
        import("@tiptap/extension-image"),
        import("@tiptap/extension-table"),
        import("@tiptap/extension-highlight"),
        import("@tiptap/extension-details"),
    ]);

    // Loaded only for a field that declares tags.
    const mergeTagExtension = hasMergeTags.value ? await loadMergeTag(core as unknown as MergeTagDependencies) : null;

    // The stylesheet paints the hint from `.is-editor-empty[data-placeholder]`, which only this
    // extension writes; StarterKit does not include it.
    const placeholderExtension =
        props.placeholder === undefined ? null : (await import("@tiptap/extensions")).Placeholder.configure({ placeholder: props.placeholder });

    // Unmounted while Tiptap loaded, so there is nothing to attach to.
    if (unmounted) {
        return;
    }

    /**
     * TextAlign, re-declared to render a class rather than an inline style. The values are the CSS
     * logical keywords, matching core's button names (alignStart, alignEnd), so one vocabulary
     * spans the button, the stored class and the stylesheet.
     */
    const ALIGNMENTS = ["start", "center", "end", "justify"];

    const AlignByClass = textAlign.TextAlign.extend({
        addGlobalAttributes() {
            return [
                {
                    types: ["heading", "paragraph"],
                    attributes: {
                        textAlign: {
                            default: null,
                            parseHTML: (element: HTMLElement) =>
                                ALIGNMENTS.find((alignment) => element.classList.contains(`oriel-align-${alignment}`)) ?? null,
                            renderHTML: (attributes: Record<string, unknown>) =>
                                typeof attributes.textAlign === "string"
                                    ? { class: `oriel-align-${attributes.textAlign}` }
                                    : {},
                        },
                    },
                },
            ];
        },
    }).configure({ types: ["heading", "paragraph"], alignments: ALIGNMENTS });

    // `data-id` names a stored file whose URL the server re-signs on every render. The width,
    // height and alt are read through the belt's own table (richContentBelt.ts), and a resize
    // writes attributes, never a style.
    const ImageWithId = image.Image.extend({
        addAttributes() {
            return {
                ...(this as unknown as { parent?: () => Record<string, unknown> }).parent?.(),
                id: {
                    default: null,
                    parseHTML: (element: HTMLElement) => element.getAttribute("data-id"),
                    renderHTML: (attributes: Record<string, unknown>) =>
                        typeof attributes.id === "string" ? { "data-id": attributes.id } : {},
                },
                ...imageAttributes(),
            };
        },
    }).configure(props.resizableImages === true ? { resize: { enabled: true, alwaysPreserveAspectRatio: true } } : {});

    const tail = core as unknown as TailDependencies;
    const { grid, gridColumn } = createGrid(tail);

    const instance = new core.Editor({
        element: surface.value,
        editable: props.disabled !== true,
        content: model.value ?? "",
        extensions: [
            withoutLinkClass(
                StarterKit.configure({
                    heading: { levels: [1, 2, 3, 4, 5, 6] },
                    // The narrowed link belt (see docs/security-audit.md), configured through
                    // StarterKit, which provides the Link extension.
                    link: {
                        isAllowedUri: (url: string, ctx: { defaultValidate: (candidate: string) => boolean }) =>
                            isDisplayBeltUri(url, ctx.defaultValidate),
                    },
                }),
            ) as typeof ImageWithId,
            subscript.Subscript,
            superscript.Superscript,
            highlight.Highlight,
            details.Details,
            details.DetailsSummary,
            details.DetailsContent,
            createSmall(tail) as typeof ImageWithId,
            createLead(tail) as typeof ImageWithId,
            createTextColor(tail, () => props.textColors ?? {}) as typeof ImageWithId,
            grid as typeof ImageWithId,
            gridColumn as typeof ImageWithId,
            AlignByClass,
            ImageWithId,
            table.TableKit.configure({ table: { resizable: false } }),
            ...(mergeTagExtension === null ? [] : [mergeTagExtension as typeof ImageWithId]),
            ...(placeholderExtension === null ? [] : [placeholderExtension as unknown as typeof ImageWithId]),
        ],
        editorProps: {
            attributes: {
                // The surface is a contenteditable div, so name, role and the multiline hint must
                // be stated: a div has none of a textarea's semantics.
                id,
                role: "textbox",
                "aria-multiline": "true",
                "aria-label": props.label ?? "",
                class: "oriel-prose min-h-40 px-3 py-2 focus:outline-none",
                ...(props.required === true ? { "aria-required": "true" } : {}),
                ...(props.placeholder !== undefined ? { "data-placeholder": props.placeholder } : {}),
            },
        },
    }) as unknown as EditorLike;

    instance.on("update", () => {
        // The wire value is HTML. An editor emptied back to one blank paragraph is empty rather
        // than "<p></p>", so a required field does not pass on invisible markup.
        const html = instance.getHTML();
        model.value = html === "<p></p>" ? "" : html;
        readActiveState();

        if (props.live === true) {
            validate();
        }
    });

    instance.on("selectionUpdate", readActiveState);
    instance.on("transaction", readActiveState);

    editor.value = markRaw(instance);
    readActiveState();
});

onBeforeUnmount(() => {
    unmounted = true;
    unmountSuggestion?.();
    editor.value?.destroy();
    editor.value = null;
});

watch(
    () => props.disabled,
    (disabled) => editor.value?.setEditable(disabled !== true),
);

/**
 * An external change (a reset, a prefill) is written into the editor only when it differs from
 * what it holds: setContent on every keystroke would fight the caret.
 */
watch(model, (next) => {
    const instance = editor.value;

    if (instance === null) {
        return;
    }

    const current = instance.getHTML();
    const incoming = next ?? "";

    if (incoming !== current && !(incoming === "" && current === "<p></p>")) {
        instance.commands.setContent(incoming, { emitUpdate: false });
    }
});

// Commands.

function run(apply: (chain: ChainLike) => ChainLike) {
    const instance = editor.value;

    if (instance === null) {
        return;
    }

    apply(instance.chain().focus()).run();

    readActiveState();
}

function onToolbarAction(button: string) {
    if (button === "mergeTags" || button === "textColor" || button === "grid") {
        openPanel.value = openPanel.value === button ? null : button;

        return;
    }

    if (button === "details") {
        run((c) => (activeButtons.value.details === true ? c.unsetDetails() : c.setDetails()));

        return;
    }

    if (button === "gridDelete") {
        if (inGrid.value) {
            run((c) => c.deleteNode("grid"));
        }

        return;
    }

    if (button === "attachFiles") {
        fileInput.value?.click();

        return;
    }

    if (button === "link") {
        promptForLink();

        return;
    }

    const command = COMMANDS[button];

    if (command !== undefined) {
        run(command);
    }
}

const COMMANDS: Record<string, (chain: ChainLike) => ChainLike> = {
    bold: (c) => c.toggleBold(),
    italic: (c) => c.toggleItalic(),
    underline: (c) => c.toggleUnderline(),
    strike: (c) => c.toggleStrike(),
    subscript: (c) => c.toggleSubscript(),
    superscript: (c) => c.toggleSuperscript(),
    code: (c) => c.toggleCode(),
    h1: (c) => c.toggleHeading({ level: 1 }),
    h2: (c) => c.toggleHeading({ level: 2 }),
    h3: (c) => c.toggleHeading({ level: 3 }),
    h4: (c) => c.toggleHeading({ level: 4 }),
    h5: (c) => c.toggleHeading({ level: 5 }),
    h6: (c) => c.toggleHeading({ level: 6 }),
    highlight: (c) => c.toggleHighlight(),
    small: (c) => c.toggleSmall(),
    lead: (c) => c.toggleLead(),
    paragraph: (c) => c.setParagraph(),
    alignStart: (c) => c.setTextAlign("start"),
    alignCenter: (c) => c.setTextAlign("center"),
    alignEnd: (c) => c.setTextAlign("end"),
    alignJustify: (c) => c.setTextAlign("justify"),
    blockquote: (c) => c.toggleBlockquote(),
    codeBlock: (c) => c.toggleCodeBlock(),
    bulletList: (c) => c.toggleBulletList(),
    orderedList: (c) => c.toggleOrderedList(),
    horizontalRule: (c) => c.setHorizontalRule(),
    table: (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
    clearFormatting: (c) => c.unsetAllMarks().clearNodes(),
    undo: (c) => c.undo(),
    redo: (c) => c.redo(),
    tableAddColumnBefore: (c) => c.addColumnBefore(),
    tableAddColumnAfter: (c) => c.addColumnAfter(),
    tableDeleteColumn: (c) => c.deleteColumn(),
    tableAddRowBefore: (c) => c.addRowBefore(),
    tableAddRowAfter: (c) => c.addRowAfter(),
    tableDeleteRow: (c) => c.deleteRow(),
    tableMergeCells: (c) => c.mergeCells(),
    tableSplitCell: (c) => c.splitCell(),
    tableToggleHeaderRow: (c) => c.toggleHeaderRow(),
    tableToggleHeaderCell: (c) => c.toggleHeaderCell(),
    tableDelete: (c) => c.deleteTable(),
};

/**
 * A link is the one command needing a value from the reader. `window.prompt` rather than a modal:
 * a modal would be a second focus trap inside a form field, and EasyMDE's drawLink uses the prompt
 * too, so both editors behave alike. The href is never trusted; the server's allow-list decides
 * whether it survives.
 */
function promptForLink() {
    const href = window.prompt(t("link"));

    if (href === null) {
        return;
    }

    if (href === "") {
        run((c) => c.unsetLink());

        return;
    }

    run((c) => c.setLink({ href }));
}

// Attachments, on the markdown editor's URL contract.

async function onFileChosen(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];

    input.value = "";

    if (file === undefined || props.fileAttachmentsUrl === undefined) {
        return;
    }

    const types = props.fileAttachmentsAcceptedFileTypes ?? DEFAULT_ATTACHMENT_TYPES;

    // Shared with the markdown editor so the two agree on which files to refuse.
    if (refusesAttachmentType(file.type, types)) {
        attachmentError.value = t("wrong_type");

        return;
    }

    const maxSize = props.fileAttachmentsMaxSize ?? DEFAULT_ATTACHMENT_MAX_SIZE;

    if (file.size > maxSize * 1024) {
        attachmentError.value = t("attachment_failed");

        return;
    }

    attaching.value = true;
    attachmentError.value = null;

    const body = new FormData();
    body.append("file", file);

    const result = await sendForm(props.fileAttachmentsUrl, body, { method: props.fileAttachmentsMethod });

    attaching.value = false;

    if (!result.ok) {
        attachmentError.value = t("attachment_failed");

        return;
    }

    const data = result.data as { url?: unknown; id?: unknown } | null;
    const returned = data?.url;

    if (typeof returned !== "string") {
        attachmentError.value = t("attachment_failed");

        return;
    }

    // The alt text is the file's name, as in the markdown editor. v5 offers an alt field
    // defaulting to empty, permitting an image with no accessible name; this never produces one.
    const fileId = typeof data?.id === "string" && data.id !== "" ? data.id : undefined;
    run((c) => c.setImage({ src: returned, alt: file.name, ...(fileId === undefined ? {} : { id: fileId }) }));
}

// Merge tags: v5's panel, its `{{` list and its drag.

async function loadMergeTag(core: MergeTagDependencies): Promise<unknown> {
    const [{ Suggestion }, { Plugin, PluginKey }] = await Promise.all([
        import("@tiptap/suggestion"),
        import("@tiptap/pm/state"),
    ]);

    return createMergeTag(
        { Node: core.Node, mergeAttributes: core.mergeAttributes, Plugin, PluginKey, Suggestion } as unknown as MergeTagDependencies,
        () => mergeTags.value,
        { onStart: startSuggestion, onUpdate: updateSuggestion, onKeyDown: suggestionKeydown, onExit: endSuggestion },
        "mx-0.5 inline-block whitespace-nowrap rounded-sm bg-muted px-1 font-medium text-foreground",
    );
}

function insertMergeTag(tagId: string) {
    run((c) => c.insertContent([{ type: MERGE_TAG, attrs: { id: tagId } }, { type: "text", text: " " }]));
}

function onMergeTagDragStart(event: DragEvent, tagId: string) {
    event.dataTransfer?.setData(MERGE_TAG_DRAG_TYPE, tagId);
    event.dataTransfer?.setData("text/plain", `{{ ${mergeTags.value[tagId] ?? tagId} }}`);
}

function closePanel() {
    openPanel.value = null;
    editor.value?.chain().focus().run();
}

// Text colour: the palette panel, a custom pick, and removal.

const hasTextColors = computed(() => groups.value.flat().includes("textColor") && Object.keys(props.textColors ?? {}).length > 0);

function pickColor(name: string) {
    const instance = editor.value;

    // A caret inside a coloured run recolours the run, as v5 does; a selection is never widened.
    const widen = instance?.state.selection.empty === true && currentColor.value !== null;

    run((c) => (widen ? c.extendMarkRange("textColor") : c).setTextColor({ color: name }));
}

function pickCustomColor(event: Event) {
    pickColor((event.target as HTMLInputElement).value);
}

function removeColor() {
    const instance = editor.value;
    const widen = instance?.state.selection.empty === true && currentColor.value !== null;

    run((c) => (widen ? c.extendMarkRange("textColor") : c).unsetTextColor());
}

/** The picker's value: the stored colour when it is a hex, else black, which `type=color` requires. */
const customPickerValue = computed(() => (/^#[0-9a-f]{6}$/i.test(currentColor.value ?? "") ? (currentColor.value as string) : "#000000"));

// Columns: v5's preset list, breakpoint, count and the asymmetric pair.

const GRID_PRESETS: Record<string, { key: string; columns?: number; start?: number; end?: number }> = {
    two: { key: "gridPresetTwo", columns: 2 },
    three: { key: "gridPresetThree", columns: 3 },
    four: { key: "gridPresetFour", columns: 4 },
    five: { key: "gridPresetFive", columns: 5 },
    two_start_third: { key: "gridPresetTwoStartThird", start: 1, end: 2 },
    two_end_third: { key: "gridPresetTwoEndThird", start: 2, end: 1 },
    two_start_fourth: { key: "gridPresetTwoStartFourth", start: 1, end: 3 },
    two_end_fourth: { key: "gridPresetTwoEndFourth", start: 3, end: 1 },
};

const BREAKPOINT_LABELS: Record<GridBreakpoint, string> = {
    default: "gridBreakpointDefault",
    sm: "gridBreakpointSm",
    md: "gridBreakpointMd",
    lg: "gridBreakpointLg",
    xl: "gridBreakpointXl",
    "2xl": "gridBreakpoint2xl",
};

const gridPreset = ref("");
const gridFromBreakpoint = ref<GridBreakpoint>("lg");
const gridAsymmetric = ref(false);
const gridColumnCount = ref(2);
const gridStart = ref(1);
const gridEnd = ref(1);

function applyGridPreset() {
    const preset = GRID_PRESETS[gridPreset.value];

    if (preset === undefined) {
        return;
    }

    gridAsymmetric.value = preset.columns === undefined;
    gridColumnCount.value = preset.columns ?? gridColumnCount.value;
    gridStart.value = preset.start ?? gridStart.value;
    gridEnd.value = preset.end ?? gridEnd.value;
}

/** The two widths share the twelve tracks the stylesheet defines, so each is capped by the other. */
function clampSpans(changed: "start" | "end") {
    const clamp = (value: number, max: number) => Math.min(Math.max(Math.trunc(value) || 1, 1), max);

    if (changed === "start") {
        gridStart.value = clamp(gridStart.value, MAX_GRID_TRACKS - 1);
        gridEnd.value = clamp(gridEnd.value, MAX_GRID_TRACKS - gridStart.value);
    } else {
        gridEnd.value = clamp(gridEnd.value, MAX_GRID_TRACKS - 1);
        gridStart.value = clamp(gridStart.value, MAX_GRID_TRACKS - gridEnd.value);
    }
}

function insertGrid() {
    const count = Math.min(Math.max(Math.trunc(gridColumnCount.value) || 2, 2), MAX_GRID_TRACKS);
    const columns = gridAsymmetric.value ? [gridStart.value, gridEnd.value] : Array.from({ length: count }, () => 1);
    const fromBreakpoint = gridFromBreakpoint.value;

    run((c) => c.insertGrid({ columns, fromBreakpoint }));
    openPanel.value = null;
}

// The image panel: alt text, and a width for a reader who cannot drag a handle.

const showImagePanel = computed(() => imageSelected.value && (props.editableImageAlt === true || props.resizableImages === true));

function setImageAlt(event: Event) {
    editor.value?.commands.updateAttributes("image", { alt: (event.target as HTMLInputElement).value });
}

function setImageWidth(event: Event) {
    const raw = (event.target as HTMLInputElement).value;
    const width = Number(raw);

    // A cleared field removes both sizes; a width alone lets the browser keep the aspect ratio.
    editor.value?.commands.updateAttributes("image", raw === "" || !(width > 0) ? { width: null, height: null } : { width, height: null });
}

// Sticky: the toolbar holds its place, and the panels sit under it when both stick.

const toolbarWrap = ref<HTMLDivElement | null>(null);
const toolbarHeight = ref(0);
let toolbarObserver: ResizeObserver | null = null;

const stickyStyle = computed<Record<string, string>>(() => ({
    ...(props.stickyOffset === undefined ? {} : { "--oriel-rich-sticky-offset": props.stickyOffset }),
    ...(props.stickyToolbar === true && props.stickyPanels === true ? { "--oriel-rich-toolbar-height": `${toolbarHeight.value}px` } : {}),
}));

onMounted(() => {
    if (toolbarWrap.value === null || props.stickyToolbar !== true || props.stickyPanels !== true || typeof ResizeObserver === "undefined") {
        return;
    }

    toolbarObserver = new ResizeObserver(([entry]) => {
        toolbarHeight.value = Math.round(entry?.contentRect.height ?? 0);
    });
    toolbarObserver.observe(toolbarWrap.value);
});

onBeforeUnmount(() => toolbarObserver?.disconnect());

const panelId = `${id}-merge-tags-panel`;
const suggestionId = `${id}-merge-tags`;
const optionId = (index: number) => `${id}-merge-tag-${index}`;

const suggestion = ref<{ items: MergeTagItem[]; selected: number } | null>(null);
const suggestionPopup = ref<HTMLElement | null>(null);
let chooseItem: ((item: MergeTagItem) => void) | null = null;
let unmountSuggestion: (() => void) | null = null;

/**
 * The surface stays `role="textbox"` while the list is open, so the list is announced through the
 * ARIA a textbox may carry (`aria-autocomplete`, `aria-controls`, `aria-activedescendant`) plus a
 * polite live region, since not every screen reader follows an active descendant from a textbox.
 * v5's list carries no ARIA at all.
 */
function describeSuggestion() {
    const surfaceElement = editor.value?.view.dom;

    if (surfaceElement === undefined) {
        return;
    }

    const state = suggestion.value;

    if (state === null) {
        ["aria-autocomplete", "aria-controls", "aria-activedescendant"].forEach((name) => surfaceElement.removeAttribute(name));

        return;
    }

    surfaceElement.setAttribute("aria-autocomplete", "list");
    surfaceElement.setAttribute("aria-controls", suggestionId);

    if (state.items.length > 0) {
        surfaceElement.setAttribute("aria-activedescendant", optionId(state.selected));
    } else {
        surfaceElement.removeAttribute("aria-activedescendant");
    }
}

const suggestionAnnouncement = computed(() => {
    const state = suggestion.value;

    if (state === null) {
        return "";
    }

    const item = state.items[state.selected];

    return item === undefined ? t("noMergeTagSearchResults") : `${item.label}, ${state.selected + 1} / ${state.items.length}`;
});

async function startSuggestion(list: SuggestionProps) {
    suggestion.value = { items: list.items, selected: 0 };
    chooseItem = list.command;
    describeSuggestion();

    await nextTick();

    if (suggestionPopup.value !== null && suggestion.value !== null) {
        unmountSuggestion = list.mount(suggestionPopup.value);
    }
}

function updateSuggestion(list: SuggestionProps) {
    const selected = suggestion.value?.selected ?? 0;

    suggestion.value = { items: list.items, selected: selected < list.items.length ? selected : 0 };
    chooseItem = list.command;
    describeSuggestion();
}

function endSuggestion() {
    unmountSuggestion?.();
    unmountSuggestion = null;
    chooseItem = null;
    suggestion.value = null;
    describeSuggestion();
}

function chooseSuggestion(index: number) {
    const item = suggestion.value?.items[index];

    if (item !== undefined) {
        chooseItem?.(item);
    }
}

function suggestionKeydown(event: KeyboardEvent): boolean {
    const state = suggestion.value;

    if (state === null) {
        return false;
    }

    const count = state.items.length;

    switch (event.key) {
        case "ArrowDown":
        case "ArrowUp":
            if (count > 0) {
                state.selected = (state.selected + (event.key === "ArrowDown" ? 1 : count - 1)) % count;
                describeSuggestion();
            }

            return true;
        case "Enter":
        case "Tab":
            if (count === 0) {
                return false;
            }

            chooseSuggestion(state.selected);

            return true;
        case "Escape":
            return true;
        default:
            return false;
    }
}
</script>

<template>
    <OrielFieldFrame
        :label="label"
        :hidden-label="hiddenLabel"
        :inline-label="inlineLabel"
        :required="required"
        :helper-text="helperText"
        :hint="hint"
        :hint-icon="hintIcon"
        :hint-icon-tooltip="hintIconTooltip"
        :hint-color="hintColor"
        :extra-field-wrapper-attributes="extraFieldWrapperAttributes"
        :error="error"
        :errors="errors"
        :control-id="id"
        :slots="node?.slots"
    >
        <template #control>

        <!--
          The field-level class distinguishes this editor's toolbar from the markdown editor's on
          one page, since both are named "Formatting".
        -->
        <div class="oriel-rich-field relative flex flex-col" :style="stickyStyle">
            <!--
              The toolbar's own wrapper carries the sticky position and an opaque background: the
              toolbar paints a translucent one, which would show the text scrolling beneath it.
            -->
            <div
                ref="toolbarWrap"
                data-slot="rich-toolbar-wrap"
                :class="stickyToolbar ? 'sticky top-[var(--oriel-rich-sticky-offset,0px)] z-20 bg-background' : undefined"
            >
                <OrielEditorToolbar
                    :groups="groups"
                    :icons="ICONS"
                    :disabled="disabled"
                    :labels="buttonLabels"
                    :active="activeButtons"
                    :inactive="{ gridDelete: !inGrid }"
                    :expanded="expandedButtons"
                    :toolbar-label="t('toolbar')"
                    @action="onToolbarAction"
                />
            </div>

            <div
                v-if="hasPanel"
                data-slot="rich-panels"
                :class="stickyPanels ? 'sticky top-[calc(var(--oriel-rich-sticky-offset,0px)_+_var(--oriel-rich-toolbar-height,0px))] z-10 bg-background' : undefined"
            >
                <div
                    v-if="hasMergeTags && panelOpen"
                    :id="panelId"
                    role="region"
                    :aria-label="t('mergeTags')"
                    data-slot="rich-merge-tags"
                    class="border border-b-0 border-input bg-background px-3 py-2"
                >
                    <div class="flex items-center justify-between gap-2">
                        <p class="text-sm font-medium text-foreground">{{ t("mergeTags") }}</p>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            class="size-7 text-muted-foreground hover:text-foreground"
                            :aria-label="t('closePanel')"
                            @click="closePanel"
                        >
                            <X aria-hidden="true" />
                        </Button>
                    </div>
                    <ul class="mt-1 flex flex-wrap gap-1.5">
                        <li v-for="(tagLabel, tagId) in mergeTags" :key="tagId">
                            <button
                                type="button"
                                draggable="true"
                                :disabled="disabled"
                                class="rounded-sm bg-muted px-1.5 py-0.5 text-sm font-medium text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
                                @click="insertMergeTag(String(tagId))"
                                @dragstart="onMergeTagDragStart($event, String(tagId))"
                            >
                                {{ tagLabel }}
                            </button>
                        </li>
                    </ul>
                </div>

                <div
                    v-if="hasTextColors && openPanel === 'textColor'"
                    role="region"
                    :aria-label="t('textColor')"
                    data-slot="rich-text-color"
                    class="border border-b-0 border-input bg-background px-3 py-2"
                >
                    <div class="flex items-center justify-between gap-2">
                        <p class="text-sm font-medium text-foreground">{{ t("textColor") }}</p>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            class="size-7 text-muted-foreground hover:text-foreground"
                            :aria-label="t('closePanel')"
                            @click="closePanel"
                        >
                            <X aria-hidden="true" />
                        </Button>
                    </div>
                    <ul class="mt-1 flex flex-wrap gap-1.5">
                        <li v-for="(entry, colorName) in textColors" :key="colorName">
                            <button
                                type="button"
                                :disabled="disabled"
                                :aria-label="entry.label"
                                :aria-pressed="currentColor === String(colorName)"
                                :title="entry.label"
                                data-slot="rich-color-swatch"
                                class="oriel-color-swatch size-6 rounded-md ring-1 ring-border ring-inset focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50 aria-pressed:outline-2 aria-pressed:outline-offset-2 aria-pressed:outline-foreground"
                                :style="{ '--color': entry.color, '--dark-color': entry.darkColor ?? entry.color }"
                                @click="pickColor(String(colorName))"
                            />
                        </li>
                    </ul>
                    <div class="mt-2 flex flex-wrap items-center gap-3">
                        <Button type="button" variant="outline" size="sm" :disabled="disabled || currentColor === null" @click="removeColor">
                            {{ t("textColorRemove") }}
                        </Button>
                        <label v-if="customTextColors" class="flex items-center gap-2 text-sm text-foreground">
                            {{ t("textColorCustom") }}
                            <input
                                type="color"
                                data-slot="rich-custom-color"
                                :value="customPickerValue"
                                :disabled="disabled"
                                class="h-7 w-9 cursor-pointer rounded-md border border-input bg-transparent p-0.5"
                                @change="pickCustomColor"
                            >
                        </label>
                    </div>
                </div>

                <div
                    v-if="openPanel === 'grid'"
                    role="region"
                    :aria-label="t('grid')"
                    data-slot="rich-grid"
                    class="border border-b-0 border-input bg-background px-3 py-2"
                >
                    <div class="flex items-center justify-between gap-2">
                        <p class="text-sm font-medium text-foreground">{{ t("grid") }}</p>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            class="size-7 text-muted-foreground hover:text-foreground"
                            :aria-label="t('closePanel')"
                            @click="closePanel"
                        >
                            <X aria-hidden="true" />
                        </Button>
                    </div>
                    <div class="mt-1 grid gap-3 sm:grid-cols-2">
                        <label class="grid gap-1 text-sm text-foreground">
                            {{ t("gridPreset") }}
                            <select v-model="gridPreset" class="h-8 rounded-md border border-input bg-background px-2 text-sm" @change="applyGridPreset">
                                <option value="">{{ t("gridPresetPlaceholder") }}</option>
                                <option v-for="(preset, presetName) in GRID_PRESETS" :key="presetName" :value="presetName">{{ t(preset.key) }}</option>
                            </select>
                        </label>
                        <label class="grid gap-1 text-sm text-foreground">
                            {{ t("gridFromBreakpoint") }}
                            <select v-model="gridFromBreakpoint" class="h-8 rounded-md border border-input bg-background px-2 text-sm">
                                <option v-for="breakpoint in GRID_BREAKPOINTS" :key="breakpoint" :value="breakpoint">{{ t(BREAKPOINT_LABELS[breakpoint]) }}</option>
                            </select>
                        </label>
                        <label class="flex items-center gap-2 text-sm text-foreground sm:col-span-2">
                            <input v-model="gridAsymmetric" type="checkbox" class="size-4">
                            {{ t("gridAsymmetric") }}
                        </label>
                        <label v-if="!gridAsymmetric" class="grid gap-1 text-sm text-foreground">
                            {{ t("gridColumns") }}
                            <input v-model.number="gridColumnCount" type="number" min="2" :max="MAX_GRID_TRACKS" class="h-8 rounded-md border border-input bg-background px-2 text-sm">
                        </label>
                        <template v-else>
                            <label class="grid gap-1 text-sm text-foreground">
                                {{ t("gridStartSpan") }}
                                <input v-model.number="gridStart" type="number" min="1" :max="MAX_GRID_TRACKS - 1" class="h-8 rounded-md border border-input bg-background px-2 text-sm" @change="clampSpans('start')">
                            </label>
                            <label class="grid gap-1 text-sm text-foreground">
                                {{ t("gridEndSpan") }}
                                <input v-model.number="gridEnd" type="number" min="1" :max="MAX_GRID_TRACKS - 1" class="h-8 rounded-md border border-input bg-background px-2 text-sm" @change="clampSpans('end')">
                            </label>
                        </template>
                    </div>
                    <div class="mt-2">
                        <Button type="button" variant="outline" size="sm" :disabled="disabled" @click="insertGrid">{{ t("gridInsert") }}</Button>
                    </div>
                </div>

                <div
                    v-if="showImagePanel"
                    role="region"
                    :aria-label="t('imageToolbar')"
                    data-slot="rich-image"
                    class="border border-b-0 border-input bg-background px-3 py-2"
                >
                    <p class="text-sm font-medium text-foreground">{{ t("imageToolbar") }}</p>
                    <div class="mt-1 flex flex-wrap items-end gap-3">
                        <label v-if="editableImageAlt" class="grid min-w-0 flex-1 gap-1 text-sm text-foreground">
                            {{ t("imageAlt") }}
                            <input
                                type="text"
                                data-slot="rich-image-alt"
                                :value="imageAlt"
                                :maxlength="MAX_ALT_LENGTH"
                                :disabled="disabled"
                                class="h-8 rounded-md border border-input bg-background px-2 text-sm"
                                @input="setImageAlt"
                            >
                        </label>
                        <label v-if="resizableImages" class="grid gap-1 text-sm text-foreground">
                            {{ t("imageWidth") }}
                            <input
                                type="number"
                                data-slot="rich-image-width"
                                min="1"
                                :max="MAX_DIMENSION"
                                :value="imageWidth ?? ''"
                                :disabled="disabled"
                                class="h-8 w-28 rounded-md border border-input bg-background px-2 text-sm"
                                @change="setImageWidth"
                            >
                        </label>
                    </div>
                </div>
            </div>

            <!--
              Docked rather than floating (see the file docblock), and rendered only while the
              caret is in a table, so it is never an empty row of inert controls.
            -->
            <OrielEditorToolbar
                v-if="canReachTable && inTable"
                :groups="[TABLE_TOOLS]"
                :icons="ICONS"
                :disabled="disabled"
                :labels="buttonLabels"
                :toolbar-label="t('tableToolbar')"
                class="rounded-none"
                @action="onToolbarAction"
            />

            <div
                ref="surface"
                class="oriel-rich-editor rounded-b-md border border-input"
                :data-invalid="error ? true : undefined"
            />

            <div
                v-if="suggestion"
                :id="suggestionId"
                ref="suggestionPopup"
                class="z-50 min-w-48 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md"
            >
                <ul v-if="suggestion.items.length > 0" role="listbox" :aria-label="t('mergeTags')">
                    <li
                        v-for="(item, index) in suggestion.items"
                        :id="optionId(index)"
                        :key="item.id"
                        role="option"
                        :aria-selected="index === suggestion.selected"
                        class="cursor-pointer rounded-sm px-2 py-1.5 text-sm"
                        :class="index === suggestion.selected ? 'bg-accent text-accent-foreground' : undefined"
                        @mousedown.prevent
                        @click="chooseSuggestion(index)"
                    >
                        {{ item.label }}
                    </li>
                </ul>
                <p v-else class="px-2 py-1.5 text-sm text-muted-foreground">{{ t("noMergeTagSearchResults") }}</p>
            </div>
            <span v-if="hasMergeTags" class="sr-only" aria-live="polite">{{ suggestionAnnouncement }}</span>

            <p v-if="attaching" class="mt-2 text-sm text-muted-foreground">
                {{ t("attaching").replace(":name", "") }}
            </p>
            <p v-else-if="attachmentError" class="mt-2 text-sm text-destructive">
                {{ attachmentError }}
            </p>

            <input
                v-if="hasAttachments"
                ref="fileInput"
                type="file"
                class="sr-only"
                :accept="(fileAttachmentsAcceptedFileTypes ?? DEFAULT_ATTACHMENT_TYPES).join(',')"
                tabindex="-1"
                aria-hidden="true"
                @change="onFileChosen"
            >
        </div>

        </template>
    </OrielFieldFrame>
</template>
