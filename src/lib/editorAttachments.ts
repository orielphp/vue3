/**
 * The attachment defaults both editors share. The core omits a prop that equals its default, so
 * the adapter holds the default accepted types and size ceiling; one copy keeps the two editors
 * from drifting. Values match Filament v5.
 */
export const DEFAULT_ATTACHMENT_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

/** Kilobytes, matching the wire's own unit. */
export const DEFAULT_ATTACHMENT_MAX_SIZE = 12288;

/**
 * Whether an attachment's MIME type is refused by the author's declared list, the one rule both
 * editors ask. An empty list means no restriction, as on the server
 * (`HasFileAttachments::validateFileAttachment()` adds `mimetypes:` only for a non-empty list) and
 * as HTML's `accept=""`; refusing every attachment is spelled by declaring no endpoint.
 *
 * A pre-flight affordance, never the enforcement: the server re-checks type and size.
 */
export function refusesAttachmentType(type: string, accepted: readonly string[]): boolean {
    return accepted.length > 0 && !accepted.includes(type);
}

/** The English words of the attachment flow both editors show when the server sends none. */
export const ATTACHMENT_FALLBACKS: Record<string, string> = {
    attachment_failed: "That attachment could not be uploaded. Try again.",
    attaching: "Attaching :name",
    wrong_type: "That file type is not accepted.",
};
