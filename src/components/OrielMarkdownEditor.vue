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
 * The markdown editor (ADR-0056).
 *
 * THE WIDGET IS EasyMDE, LOADED LAZILY, which is the standing-rule-2 exception
 * this bundle took and recorded. Two things make the exception bounded rather
 * than open-ended. The import is DYNAMIC, so a consumer whose pages contain no
 * markdown field never downloads it (measured: the library is 483,537 bytes, and
 * with `easymde` externalised the dynamic import survives into `dist` as a bare
 * specifier for the host bundler to split). And EVERY wire semantic lives here
 * rather than in the library: the toolbar is ours, the preview is ours, and
 * EasyMDE is reduced to an editing surface driven through its public action API.
 *
 * THE SECURITY INTERLOCK, which is the sharpest thing in this file. EasyMDE binds
 * Cmd-P and F9 to its own client-side preview by default, and that preview
 * renders with `marked`, which does not sanitize. Filament v5 ships with those
 * shortcuts bound and gets away with it only by accident: `marked` is undeclared
 * in its monorepo, so the code path throws a ReferenceError instead of rendering.
 * Installing the library properly REPAIRS that bug, and a repaired bug here would
 * be an unsanitized render of reader-supplied HTML. So both shortcuts are unbound
 * explicitly below, the preview this component offers goes to the server instead,
 * and a browser test presses Cmd-P to prove nothing renders.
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
     * Chrome resolved on the server, the arrangement every field with its own
     * chrome uses. The fallbacks below are English so a hand-built node (a test,
     * a fixture) still renders named controls rather than bare icons.
     */
    translations?: Record<string, string>;
    node?: OrielNode;}>();

const id = useId();

/**
 * This editor's thirteen button names to their icons. It lived in the toolbar
 * until ADR-0057 made that component shared: the toolbar knows about groups,
 * labels and keyboard order, and each editor knows its own vocabulary.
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
 * v5's own defaults, held here rather than sent on every envelope: the core omits
 * a prop that equals its default (ADR-0002 canonical form), so the adapter is
 * where the default lives. Verified against v5.7.6.
 */
const DEFAULT_MIN_HEIGHT = "11.25rem";

const hasAttachments = computed(() => typeof props.fileAttachmentsUrl === "string");

/**
 * The default toolbar, which mirrors MarkdownEditor::defaultToolbarButtons()
 * including its `attachFiles` conditional. An absent prop means "the default";
 * an EMPTY array means "no toolbar", which is a real state the core serializes
 * deliberately, so the two cases must not collapse.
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

// ---------------------------------------------------------------------------
// The editing surface
// ---------------------------------------------------------------------------

const textarea = ref<HTMLTextAreaElement | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);

// Typed as unknown rather than as EasyMDE: the package is an OPTIONAL peer
// dependency, so its types may be absent in a consumer that never installs it,
// and a hard type import here would break their build. The narrow surface this
// component uses is described by EditorLike instead.
interface EditorLike {
    value(): string;
    value(next: string): void;
    codemirror: {
        on(event: string, handler: () => void): void;
        focus(): void;
        replaceSelection(text: string): void;
        getInputField?(): HTMLTextAreaElement | null;
    };
    toTextArea(): void;
    cleanup?: () => void;
}

const editor = ref<EditorLike | null>(null);
let unmounted = false;
type EditorAction = (editor: EditorLike) => void;
const actions = ref<Record<string, EditorAction>>({});

/** v5's button names to EasyMDE's public static actions. attachFiles is ours. */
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

    // Unmounted while EasyMDE loaded, so there is nothing left to attach to.
    if (unmounted) {
        return;
    }
    const EasyMDE = (module.default ?? module) as unknown as Record<string, EditorAction> & {
        new (options: Record<string, unknown>): EditorLike;
    };

    const instance = new EasyMDE({
        element: textarea.value,
        initialValue: model.value ?? "",
        // Ours, for the reasons in the component docblock.
        toolbar: false,
        status: false,
        // No spell checker: it is a second dictionary download and v5 turns it off too.
        spellChecker: false,
        autoDownloadFontAwesome: false,
        minHeight: props.minHeight ?? DEFAULT_MIN_HEIGHT,
        maxHeight: props.maxHeight,
        placeholder: props.placeholder,
        // THE INTERLOCK. Null unbinds a shortcut (EasyMDE merges this over its
        // defaults and its binding loop skips nulls). Without these three lines
        // Cmd-P would render reader-supplied markdown through `marked`, which
        // does not sanitize, entirely bypassing the server-side pipeline that
        // exists precisely to make that safe.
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
     * CodeMirror moves editing into a hidden textarea of its own and leaves the
     * one this component rendered behind it, so the FieldLabel's `for` now points
     * at an element the reader can no longer reach. That hidden input is a real
     * form control as far as assistive technology is concerned, and unlabelled it
     * is a CRITICAL axe failure ("Form elements must have labels") — which is
     * exactly what the first run of this component's browser test reported.
     *
     * v5 does the same repair (`markdown-editor.js` sets `aria-label` on
     * `getInputField()`) but ONLY when a label was configured, so a hiddenLabel or
     * unlabelled editor stays unnamed there. Here the fallback chain always ends
     * in a name, which is the parity-is-the-floor line again.
     */
    const input = instance.codemirror.getInputField?.();

    if (input !== undefined && input !== null) {
        input.setAttribute("aria-label", props.label ?? t("toolbar"));

        if (props.required === true) {
            input.setAttribute("aria-required", "true");
        }
    }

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

// A reset or a server-side $set rewrites the state underneath us; the editor is
// only told when the value actually differs, or every keystroke would round-trip
// through itself and lose the cursor.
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

// ---------------------------------------------------------------------------
// The preview (ADR-0056 D2): rendered on the SERVER, sanitized there
// ---------------------------------------------------------------------------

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

    // Only a string is accepted, and only from this endpoint. The markup is
    // rendered with v-html below, which is the same bend ADR-0053 made for
    // CodeEntry -- with the difference, stated in the core's MarkdownRenderer,
    // that the SOURCE here is reader-supplied rather than record-supplied, which
    // is why the server wears two belts before this line is reached.
    previewHtml.value = typeof html === "string" ? html : "";
}

function showWrite() {
    mode.value = "write";
}

// ---------------------------------------------------------------------------
// Attachments (ADR-0056 D3)
// ---------------------------------------------------------------------------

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

    // Cleared immediately so choosing the SAME file twice fires change again.
    input.value = "";

    const maxSize = props.fileAttachmentsMaxSize ?? DEFAULT_ATTACHMENT_MAX_SIZE;
    const accepted = props.fileAttachmentsAcceptedFileTypes ?? DEFAULT_ATTACHMENT_TYPES;

    // The pre-flight refusal, which is an affordance rather than the enforcement:
    // the core's validateFileAttachment() re-checks both on the server. The rule
    // itself is shared with the rich editor, which used to spell it differently.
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

    const result = await sendForm(url, body);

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

    // The markdown an attachment becomes. The alt text is the file's own name,
    // and both halves are escaped for markdown's link syntax rather than
    // interpolated raw, so a filename containing brackets cannot break out of the
    // image expression it lands in.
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
                The field-level class distinguishes this editor's toolbar from the rich
                editor's when both are on one page (ADR-0057): both are named
                "Formatting", which is the right name for each.
            -->
            <div class="oriel-markdown-field flex flex-col">
                <!-- The write/preview switch, present only when an endpoint is. -->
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
                    v-show rather than v-if: EasyMDE has taken this textarea over, so
                    unmounting it in preview mode would destroy the editor and lose
                    the undo history on every toggle.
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
