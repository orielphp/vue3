/**
 * The attachment defaults both editors hold, in one place.
 *
 * Both `OrielMarkdownEditor` and `OrielRichEditor` accept an attachment upload,
 * and both need a default accepted-type list and size ceiling because the core
 * omits a prop that equals its default (ADR-0002 canonical form), so the adapter
 * is where the default lives. They were declared twice, identically. Two copies
 * of "which files a reader may upload" is the kind of duplicate that stays
 * correct right up until one side is edited, so it is shared rather than copied.
 *
 * Values verified against Filament v5.7.6.
 */
export const DEFAULT_ATTACHMENT_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

/** Kilobytes, matching the wire's own unit. */
export const DEFAULT_ATTACHMENT_MAX_SIZE = 12288;

/**
 * Whether an attachment's MIME type is refused by the author's declared list.
 *
 * The ONE rule both editors ask, because they each used to spell it and the two
 * spellings disagreed: on an empty list Markdown accepted everything and Rich
 * refused everything (fixed 2026-08-19). An empty list means the author declared
 * no restriction, which is what the server already does for both editors
 * (`HasFileAttachments::validateFileAttachment()` adds a `mimetypes:` rule only
 * when the list is non-empty) and what HTML's own `accept=""` means. Refusing
 * every attachment is expressed by declaring no endpoint, so it needs no second
 * spelling here.
 *
 * This is the pre-flight affordance, never the enforcement: the core re-checks
 * the type and the size on the server.
 */
export function refusesAttachmentType(type: string, accepted: readonly string[]): boolean {
    return accepted.length > 0 && !accepted.includes(type);
}
