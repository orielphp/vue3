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
