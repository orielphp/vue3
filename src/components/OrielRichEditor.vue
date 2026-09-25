<script setup lang="ts">
import {
    AlignCenter,
    AlignJustify,
    AlignLeft,
    AlignRight,
    Bold,
    Code,
    Code2,
    ArrowDownToLine,
    ArrowLeftToLine,
    ArrowRightToLine,
    ArrowUpToLine,
    Eraser,
    Heading1,
    Heading2,
    Heading3,
    Italic,
    Link,
    List,
    ListOrdered,
    Minus,
    Paperclip,
    Pilcrow,
    Quote,
    Redo2,
    PanelTop,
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
} from "@lucide/vue";
import type { Component } from "vue";
import { computed, markRaw, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from "vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import OrielEditorToolbar from "@/components/editor/OrielEditorToolbar.vue";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { DEFAULT_ATTACHMENT_MAX_SIZE, DEFAULT_ATTACHMENT_TYPES, refusesAttachmentType } from "@/lib/editorAttachments";
import { useOrielField } from "@/composables/orielForm";
import { isDisplayBeltUri } from "@/lib/richLinkBelt";
import { sendForm } from "@/lib/nonVisit";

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
const props = defineProps<OrielFieldProps & {
    placeholder?: string;
    default?: string;
    toolbarButtons?: string[][];
    fileAttachmentsUrl?: string;
    fileAttachmentsMethod?: string;
    fileAttachmentsAcceptedFileTypes?: string[];
    fileAttachmentsMaxSize?: number;
    /**
     * Chrome resolved on the server. The English fallbacks let a hand-built node (a test, a
     * fixture) render named controls.
     */
    translations?: Record<string, string>;}>();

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
    paragraph: Pilcrow,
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
    paragraph: "Paragraph",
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
        hasAttachments.value ? ["table", "attachFiles"] : ["table"],
        ["undo", "redo"],
    ];
});

const buttonLabels = computed<Record<string, string>>(() =>
    Object.fromEntries(
        [...groups.value.flat(), ...TABLE_TOOLS].map((button) => [button, t(button)]),
    ),
);

const canReachTable = computed(() => groups.value.flat().includes("table"));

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
    setImage(attributes: { src: string; alt?: string }): ChainLike;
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
    commands: { setContent(content: string, options?: unknown): boolean };
    chain(): ChainLike;
    isActive(nameOrAttributes: string | Record<string, unknown>, attributes?: Record<string, unknown>): boolean;
    on(event: string, handler: () => void): void;
    destroy(): void;
    setEditable(editable: boolean): void;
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
const activeButtons = ref<Record<string, boolean>>({});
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
        paragraph: instance.isActive("paragraph"),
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
}

onMounted(async () => {
    if (surface.value === null) {
        return;
    }

    const [{ Editor }, { StarterKit }, subscript, superscript, textAlign, image, table] = await Promise.all([
        import("@tiptap/core"),
        import("@tiptap/starter-kit"),
        import("@tiptap/extension-subscript"),
        import("@tiptap/extension-superscript"),
        import("@tiptap/extension-text-align"),
        import("@tiptap/extension-image"),
        import("@tiptap/extension-table"),
    ]);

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

    const instance = new Editor({
        element: surface.value,
        editable: props.disabled !== true,
        content: model.value ?? "",
        extensions: [
            StarterKit.configure({
                heading: { levels: [1, 2, 3] },
                // The narrowed link belt (see docs/security-audit.md), configured through
                // StarterKit, which provides the Link extension.
                link: {
                    isAllowedUri: (url: string, ctx: { defaultValidate: (candidate: string) => boolean }) =>
                        isDisplayBeltUri(url, ctx.defaultValidate),
                },
            }),
            subscript.Subscript,
            superscript.Superscript,
            AlignByClass,
            image.Image,
            table.TableKit.configure({ table: { resizable: false } }),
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

    const result = await sendForm(props.fileAttachmentsUrl, body);

    attaching.value = false;

    if (!result.ok) {
        attachmentError.value = t("attachment_failed");

        return;
    }

    const returned = (result.data as { url?: unknown } | null)?.url;

    if (typeof returned !== "string") {
        attachmentError.value = t("attachment_failed");

        return;
    }

    // The alt text is the file's name, as in the markdown editor. v5 offers an alt field
    // defaulting to empty, permitting an image with no accessible name; this never produces one.
    run((c) => c.setImage({ src: returned, alt: file.name }));
}
</script>

<template>
    <Field :data-invalid="error ? true : undefined">
        <FieldLabel v-if="label" :for="id" :class="hiddenLabel ? 'sr-only' : undefined">
            {{ label }}<span v-if="required" aria-hidden="true" class="text-destructive"> *</span>
        </FieldLabel>

        <!--
          The field-level class distinguishes this editor's toolbar from the markdown editor's on
          one page, since both are named "Formatting".
        -->
        <div class="oriel-rich-field flex flex-col">
            <OrielEditorToolbar
                :groups="groups"
                :icons="ICONS"
                :disabled="disabled"
                :labels="buttonLabels"
                :active="activeButtons"
                :toolbar-label="t('toolbar')"
                @action="onToolbarAction"
            />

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

        <FieldDescription v-if="helperText">{{ helperText }}</FieldDescription>
        <FieldError :errors="errors" />
    </Field>
</template>
