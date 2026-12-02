import { computed, ref } from "vue";
import { DEFAULT_ATTACHMENT_MAX_SIZE, DEFAULT_ATTACHMENT_TYPES, refusesAttachmentType } from "@/lib/editorAttachments";
import { sendForm } from "@/lib/nonVisit";

interface AttachmentProps {
    fileAttachmentsUrl?: string;
    fileAttachmentsMethod?: string;
    fileAttachmentsMaxSize?: number;
    fileAttachmentsAcceptedFileTypes?: string[];
}

/**
 * The attachment upload both editors run: the type and size refusal, the multipart send and the
 * three failure branches. Only what an uploaded file becomes differs, so each editor passes its
 * own `insert`.
 */
export function useEditorAttachment(props: AttachmentProps, t: (key: string) => string, insert: (file: File, uploaded: { url: string; id?: string }) => void) {
    const attachingName = ref<string | null>(null);
    const attachmentError = ref<string | null>(null);

    const acceptAttribute = computed(() => (props.fileAttachmentsAcceptedFileTypes ?? DEFAULT_ATTACHMENT_TYPES).join(","));
    // A function replacer, so a file name carrying `$&` reads as written.
    const attachingLabel = computed(() => (attachingName.value === null ? null : t("attaching").replace(":name", () => attachingName.value as string)));

    async function onFileChosen(event: Event): Promise<void> {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0];

        // Cleared immediately so choosing the same file twice fires change again.
        input.value = "";

        if (file === undefined || props.fileAttachmentsUrl === undefined) {
            return;
        }

        // The pre-flight refusal, an affordance rather than the enforcement: core's
        // validateFileAttachment() re-checks on the server.
        if (refusesAttachmentType(file.type, props.fileAttachmentsAcceptedFileTypes ?? DEFAULT_ATTACHMENT_TYPES)) {
            attachmentError.value = t("wrong_type");

            return;
        }

        if (file.size > (props.fileAttachmentsMaxSize ?? DEFAULT_ATTACHMENT_MAX_SIZE) * 1024) {
            attachmentError.value = t("attachment_failed");

            return;
        }

        attachingName.value = file.name;
        attachmentError.value = null;

        const body = new FormData();
        body.append("file", file);

        const result = await sendForm(props.fileAttachmentsUrl, body, { method: props.fileAttachmentsMethod });

        attachingName.value = null;

        const data = result.ok ? (result.data as { url?: unknown; id?: unknown } | null) : null;

        if (typeof data?.url !== "string") {
            attachmentError.value = t("attachment_failed");

            return;
        }

        insert(file, { url: data.url, ...(typeof data.id === "string" && data.id !== "" ? { id: data.id } : {}) });
    }

    return { attachingLabel, attachmentError, acceptAttribute, onFileChosen };
}
