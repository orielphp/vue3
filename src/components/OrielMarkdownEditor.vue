<script setup lang="ts">
import {
    Bold,
    Code,
    Eye,
    Heading,
    Italic,
    Link,
    List,
    ListOrdered,
    LoaderCircle,
    Paperclip,
    Pencil,
    Quote,
    Redo2,
    Strikethrough,
    Table,
    Undo2,
} from "@lucide/vue";
import type { Component } from "vue";
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from "vue";
import type { OrielFieldProps } from "@/lib/fieldProps";
import OrielEditorToolbar from "@/components/editor/OrielEditorToolbar.vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { Button } from "@/components/ui/button";
import { DEFAULT_ATTACHMENT_MAX_SIZE, DEFAULT_ATTACHMENT_TYPES, refusesAttachmentType } from "@/lib/editorAttachments";
import { useOrielField } from "@/composables/orielForm";
import { sendForm, sendJson } from "@/lib/nonVisit";
import type { OrielNode } from "@/protocol";

/**
 * The markdown editor.
 *
 * The widget is EasyMDE, loaded lazily, and bounded two ways. The import is dynamic, so a consumer
 * with no markdown field never downloads it (the library is about 480 KB, and with `easymde`
 * externalised the import survives into `dist` as a bare specifier for the host bundler to split).
 * And every wire semantic lives here: the toolbar and the preview are ours, and EasyMDE is only an
 * editing surface driven through its public actions.
 *
 * The security interlock: EasyMDE binds Cmd-P and F9 to its own client-side preview, which renders
 * with `marked`, which does not sanitize. v5 ships those shortcuts bound and is safe only because
 * `marked` is undeclared there and the path throws. So both shortcuts are unbound explicitly
 * below, the preview goes to the server instead, and a browser test presses Cmd-P to prove nothing
 * renders.
 */
defineOptions({ orielReceivesNode: true });

const props = defineProps<OrielFieldProps & {
    placeholder?: string;
    default?: string;
    minHeight?: string;
    maxHeight?: string;
    toolbarButtons?: string[][];
    previewUrl?: string;
    previewMethod?: string;
    fileAttachmentsUrl?: string;
    fileAttachmentsMethod?: string;
    fileAttachmentsAcceptedFileTypes?: string[];
    fileAttachmentsMaxSize?: number;
    /**
     * Chrome resolved on the server. The fallbacks are English so a hand-built node (a test, a
     * fixture) still renders named controls.
     */
    translations?: Record<string, string>;
    node?: OrielNode;}>();

const id = useId();

/**
 * This editor's button names to their icons. The shared toolbar knows groups, labels and keyboard
 * order; each editor knows its own vocabulary.
 */
const ICONS: Record<string, Component> = {
    bold: Bold,
    italic: Italic,
    strike: Strikethrough,
    link: Link,
    heading: Heading,
    blockquote: Quote,
    codeBlock: Code,
    bulletList: List,
    orderedList: ListOrdered,
    table: Table,
    attachFiles: Paperclip,
    undo: Undo2,
    redo: Redo2,
};

const FALLBACKS: Record<string, string> = {
    write: "Write",
    preview: "Preview",
    preview_empty: "Nothing to preview yet.",
    preview_failed: "That preview could not be rendered. Try again.",
    attachment_failed: "That attachment could not be uploaded. Try again.",
    attaching: "Attaching :name",
    wrong_type: "That file type is not accepted.",
    toolbar: "Formatting",
    bold: "Bold",
    italic: "Italic",
    strike: "Strikethrough",
    link: "Link",
    heading: "Heading",
    blockquote: "Quote",
    codeBlock: "Code block",
    bulletList: "Bulleted list",
    orderedList: "Numbered list",
    table: "Table",
    attachFiles: "Attach a file",
    undo: "Undo",
    redo: "Redo",
};

function t(key: string): string {
    return props.translations?.[key] ?? FALLBACKS[key] ?? key;
}
const { model, error, errors, validate } = useOrielField<string>(() => props.name, props.default ?? "");

/**
 * v5's defaults, held here rather than sent on every envelope: core omits a prop equal to its
 * default, so the adapter is where the default lives.
 */
const DEFAULT_MIN_HEIGHT = "11.25rem";

const hasAttachments = computed(() => typeof props.fileAttachmentsUrl === "string");

/**
 * The default toolbar, mirroring MarkdownEditor::defaultToolbarButtons() including its
 * `attachFiles` conditional. Absent means the default; an empty array means no toolbar, a real
 * state core serializes, so the two must not collapse.
 */
const groups = computed<string[][]>(() => {
    if (props.toolbarButtons !== undefined) {
        return props.toolbarButtons;
    }

    return [
        ["bold", "italic", "strike", "link"],
        ["heading"],
        ["blockquote", "codeBlock", "bulletList", "orderedList"],
        hasAttachments.value ? ["table", "attachFiles"] : ["table"],
        ["undo", "redo"],
    ];
});

const buttonLabels = computed<Record<string, string>>(() =>
    Object.fromEntries(groups.value.flat().map((button) => [button, t(button)])),
);

const textarea = ref<HTMLTextAreaElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);

// Typed as unknown rather than EasyMDE: the package is an optional peer dependency whose types may
// be absent, and a hard type import would break that consumer's build. EditorLike describes the
// narrow surface used.
interface EditorLike {
    value(): string;
    value(next: string): void;
    codemirror: {
        on(event: string, handler: () => void): void;
        focus(): void;
        replaceSelection(text: string): void;
        getInputField?(): HTMLTextAreaElement | null;
        setOption(option: string, value: unknown): void;
    };
    toTextArea(): void;
    cleanup?: () => void;
}

const editor = ref<EditorLike | null>(null);
let unmounted = false;
type EditorAction = (editor: EditorLike) => void;
const actions = ref<Record<string, EditorAction>>({});

/** v5's button names to EasyMDE's public static actions; attachFiles is ours. */
const ACTION_NAMES: Record<string, string> = {
    bold: "toggleBold",
    italic: "toggleItalic",
    strike: "toggleStrikethrough",
    link: "drawLink",
    heading: "toggleHeadingSmaller",
    blockquote: "toggleBlockquote",
    codeBlock: "toggleCodeBlock",
    bulletList: "toggleUnorderedList",
    orderedList: "toggleOrderedList",
    table: "drawTable",
    undo: "undo",
    redo: "redo",
};

onMounted(async () => {
    if (textarea.value === null) {
        return;
    }

    const module = await import("easymde");

    // Unmounted while EasyMDE loaded, so there is nothing to attach to.
    if (unmounted) {
        return;
    }
    const EasyMDE = (module.default ?? module) as unknown as Record<string, EditorAction> & {
        new (options: Record<string, unknown>): EditorLike;
    };

    const instance = new EasyMDE({
        element: textarea.value,
        initialValue: model.value ?? "",
        // Ours; see the component docblock.
        toolbar: false,
        status: false,
        // No spell checker: a second dictionary download, and v5 turns it off too.
        spellChecker: false,
        autoDownloadFontAwesome: false,
        minHeight: props.minHeight ?? DEFAULT_MIN_HEIGHT,
        maxHeight: props.maxHeight,
        placeholder: props.placeholder,
        // The interlock. Null unbinds a shortcut (EasyMDE merges this over its defaults and skips
        // nulls). Without it Cmd-P would render reader-supplied markdown through `marked`, which
        // does not sanitize, bypassing the server-side pipeline.
        shortcuts: {
            togglePreview: null,
            toggleSideBySide: null,
            toggleFullScreen: null,
        },
    });

    for (const [button, name] of Object.entries(ACTION_NAMES)) {
        const action = EasyMDE[name];

        if (typeof action === "function") {
            actions.value[button] = action;
        }
    }

    /**
     * CodeMirror moves editing into a hidden textarea of its own, leaving the FieldLabel's `for`
     * pointing at an element the reader cannot reach. That textarea is a real form control to
     * assistive technology, and unlabelled it is a critical axe failure. v5 does the same repair
     * only when a label is configured; here the fallback chain always ends in a name.
     */
    const input = instance.codemirror.getInputField?.();

    if (input !== undefined && input !== null) {
        input.setAttribute("aria-label", props.label ?? t("toolbar"));

        if (props.required === true) {
            input.setAttribute("aria-required", "true");
        }
    }

    // CodeMirror does not copy the textarea's disabled, so a disabled field would take typing that
    // core then drops from the save.
    instance.codemirror.setOption("readOnly", props.disabled === true);

    instance.codemirror.on("change", () => {
        model.value = instance.value();
    });

    if (props.live === true) {
        instance.codemirror.on("blur", () => validate());
    }

    editor.value = instance;
});

onBeforeUnmount(() => {
    unmounted = true;
    editor.value?.cleanup?.();
    editor.value?.toTextArea();
    editor.value = null;
});

watch(
    () => props.disabled === true,
    (disabled) => editor.value?.codemirror.setOption("readOnly", disabled),
);

// A reset or a server-side $set rewrites the state underneath; the editor is told only when the
// value differs, or every keystroke would round-trip and lose the cursor.
watch(model, (next) => {
    if (editor.value !== null && (next ?? "") !== editor.value.value()) {
        editor.value.value(next ?? "");
    }
});

function onToolbarAction(button: string) {
    if (button === "attachFiles") {
        fileInput.value?.click();

        return;
    }

    const action = actions.value[button];

    if (action !== undefined && editor.value !== null) {
        action(editor.value);
        editor.value.codemirror.focus();
    }
}

// The preview, rendered and sanitized on the server.

const mode = ref<"write" | "preview">("write");
const previewHtml = ref("");
const previewing = ref(false);
const previewFailed = ref(false);

const hasPreview = computed(() => typeof props.previewUrl === "string");

async function showPreview() {
    const url = props.previewUrl;

    if (url === undefined) {
        return;
    }

    mode.value = "preview";
    previewing.value = true;
    previewFailed.value = false;

    const result = await sendJson(
        (props.previewMethod ?? "post") as "post",
        url,
        { markdown: model.value ?? "" },
    );

    previewing.value = false;

    if (!result.ok) {
        previewFailed.value = true;
        previewHtml.value = "";

        return;
    }

    const html = (result.data as { html?: unknown } | null)?.html;

    // Only a string, only from this endpoint. It renders through v-html below, as CodeEntry does,
    // except the source here is reader-supplied, which is why the server applies two belts (see
    // core's MarkdownRenderer).
    previewHtml.value = typeof html === "string" ? html : "";
}

function showWrite() {
    mode.value = "write";
}


const attaching = ref(false);
const attachmentError = ref<string | null>(null);

const acceptAttribute = computed(() =>
    (props.fileAttachmentsAcceptedFileTypes ?? DEFAULT_ATTACHMENT_TYPES).join(","),
);

async function onFileChosen(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    const url = props.fileAttachmentsUrl;

    if (!file || url === undefined) {
        return;
    }

    // Cleared immediately so choosing the same file twice fires change again.
    input.value = "";

    const maxSize = props.fileAttachmentsMaxSize ?? DEFAULT_ATTACHMENT_MAX_SIZE;
    const accepted = props.fileAttachmentsAcceptedFileTypes ?? DEFAULT_ATTACHMENT_TYPES;

    // The pre-flight refusal, an affordance rather than the enforcement: core's
    // validateFileAttachment() re-checks on the server. The rule is shared with the rich editor.
    if (refusesAttachmentType(file.type, accepted)) {
        attachmentError.value = t("wrong_type");

        return;
    }

    if (file.size > maxSize * 1024) {
        attachmentError.value = t("attachment_failed");

        return;
    }

    attaching.value = true;
    attachmentError.value = null;

    const body = new FormData();
    body.append("file", file);

    const result = await sendForm(url, body, { method: props.fileAttachmentsMethod });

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

    // The markdown an attachment becomes. The alt text is the file's name, and both halves are
    // escaped for markdown's link syntax, so a filename with brackets cannot break out of the
    // image expression.
    const alt = file.name.replace(/[[\]]/g, "");
    const href = returned.replace(/[()\s]/g, encodeURIComponent);

    editor.value?.codemirror.replaceSelection(`![${alt}](${href})`);
    editor.value?.codemirror.focus();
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
        <template #control="{ describedBy }">
            <!--
              The field-level class distinguishes this editor's toolbar from the rich editor's on
              one page, since both are named "Formatting".
            -->
            <div class="oriel-markdown-field flex flex-col">
                <div v-if="hasPreview" class="mb-2 flex items-center gap-1">
                    <Button
                        type="button"
                        :variant="mode === 'write' ? 'secondary' : 'ghost'"
                        size="sm"
                        :aria-pressed="mode === 'write'"
                        @click="showWrite"
                    >
                        <Pencil class="size-4" aria-hidden="true" />
                        {{ t("write") }}
                    </Button>
                    <Button
                        type="button"
                        :variant="mode === 'preview' ? 'secondary' : 'ghost'"
                        size="sm"
                        :aria-pressed="mode === 'preview'"
                        @click="showPreview"
                    >
                        <Eye class="size-4" aria-hidden="true" />
                        {{ t("preview") }}
                    </Button>
                </div>

                <OrielEditorToolbar
                    v-show="mode === 'write'"
                    :groups="groups"
                    :icons="ICONS"
                    :disabled="disabled"
                    :labels="buttonLabels"
                    :toolbar-label="t('toolbar')"
                    @action="onToolbarAction"
                />

                <!--
                  v-show rather than v-if: EasyMDE has taken this textarea over, so unmounting it
                  in preview mode would destroy the editor and its undo history on every toggle.
                -->
                <div v-show="mode === 'write'" class="oriel-markdown" :data-invalid="error ? true : undefined">
                    <textarea
                        :id="id"
                        ref="textarea"
                        :disabled="disabled"
                        :aria-required="required || undefined"
                        :aria-invalid="error ? true : undefined"
                        :aria-label="label && hiddenLabel ? label : undefined"
                        :aria-describedby="describedBy"
                    />
                </div>

                <div
                    v-if="mode === 'preview'"
                    class="oriel-markdown-preview min-h-(--oriel-markdown-min-height) rounded-md border border-input p-4"
                    :style="{ '--oriel-markdown-min-height': minHeight ?? DEFAULT_MIN_HEIGHT }"
                    aria-live="polite"
                >
                    <p v-if="previewing" class="flex items-center gap-2 text-sm text-muted-foreground">
                        <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
                        {{ t("preview") }}
                    </p>
                    <p v-else-if="previewFailed" class="text-sm text-destructive">
                        {{ t("preview_failed") }}
                    </p>
                    <p v-else-if="previewHtml === ''" class="text-sm text-muted-foreground">
                        {{ t("preview_empty") }}
                    </p>
                    <!-- eslint-disable-next-line vue/no-v-html -->
                    <div v-else class="oriel-prose" v-html="previewHtml" />
                </div>

                <input
                    v-if="hasAttachments"
                    ref="fileInput"
                    type="file"
                    class="sr-only"
                    :accept="acceptAttribute"
                    tabindex="-1"
                    aria-hidden="true"
                    @change="onFileChosen"
                >

                <p v-if="attaching" class="mt-2 text-sm text-muted-foreground">
                    {{ t("attaching").replace(":name", "…") }}
                </p>
                <p v-if="attachmentError" class="mt-2 text-sm text-destructive">{{ attachmentError }}</p>
            </div>
        </template>
    </OrielFieldFrame>
</template>
