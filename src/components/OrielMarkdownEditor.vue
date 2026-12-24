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
import { frameProps, type OrielFieldProps } from "@/lib/fieldProps";
import OrielEditorToolbar from "@/components/editor/OrielEditorToolbar.vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ATTACHMENT_FALLBACKS } from "@/lib/editorAttachments";
import { useEditorAttachment } from "@/composables/orielEditorAttachment";
import { useOrielField } from "@/composables/orielForm";
import { ownEntry } from "@/lib/ownEntry";
import { sendJson } from "@/lib/nonVisit";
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
    ...ATTACHMENT_FALLBACKS,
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
    return (props.translations === undefined ? undefined : ownEntry(props.translations, key)) ?? ownEntry(FALLBACKS, key) ?? key;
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

const textarea = ref<InstanceType<typeof Textarea> | null>(null);
/** EasyMDE did not load, so the textarea stays the field. */
const unavailable = ref(false);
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

    let module: { default?: unknown };

    try {
        module = await import("easymde");
    } catch (error) {
        console.error("[oriel] The markdown editor could not load easymde, an optional peer dependency of @orielphp/vue3. If it is not installed: npm install easymde@^2.21", error);
        unavailable.value = true;

        return;
    }

    // Unmounted while EasyMDE loaded, so there is nothing to attach to.
    if (unmounted) {
        return;
    }
    const EasyMDE = (module.default ?? module) as unknown as Record<string, EditorAction> & {
        new (options: Record<string, unknown>): EditorLike;
    };

    const instance = new EasyMDE({
        element: textarea.value.$el as HTMLTextAreaElement,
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

    const action = ownEntry(actions.value, button);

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


const { attachingLabel, attachmentError, acceptAttribute, onFileChosen } = useEditorAttachment(props, t, (file, { url }) => {
    // The markdown an attachment becomes. The alt text is the file's name, and both halves are
    // escaped for markdown's link syntax, so a filename with brackets cannot break out of the
    // image expression.
    const alt = file.name.replace(/[[\]]/g, "");
    const href = url.replace(/[()\s]/g, encodeURIComponent);

    editor.value?.codemirror.replaceSelection(`![${alt}](${href})`);
    editor.value?.codemirror.focus();
});
</script>

<template>
    <OrielFieldFrame
        v-bind="frameProps(props)"
        :error="error"
        :errors="errors"
        :control-id="id"
    >
        <template #control="{ describedBy }">
            <!--
              The field-level class distinguishes this editor's toolbar from the rich editor's on
              one page, since both are named "Formatting".
            -->
            <div v-bind="extraAttributes" class="oriel-markdown-field flex flex-col">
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
                    v-if="!unavailable"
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
                    <!-- Bound from the start, so nothing typed before or without EasyMDE is lost. -->
                    <Textarea
                        :id="id"
                        ref="textarea"
                        :model-value="model ?? ''"
                        :placeholder="placeholder"
                        :style="unavailable ? { minHeight: minHeight ?? DEFAULT_MIN_HEIGHT, maxHeight } : undefined"
                        :disabled="disabled"
                        :aria-required="required || undefined"
                        :aria-invalid="error ? true : undefined"
                        :aria-label="label && hiddenLabel ? label : undefined"
                        :aria-describedby="describedBy"
                        @update:model-value="model = String($event)"
                        @blur="unavailable && props.live === true && validate()"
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

                <p v-if="attachingLabel !== null" class="mt-2 text-sm text-muted-foreground">
                    {{ attachingLabel }}
                </p>
                <p v-if="attachmentError" class="mt-2 text-sm text-destructive">{{ attachmentError }}</p>
            </div>
        </template>
    </OrielFieldFrame>
</template>
