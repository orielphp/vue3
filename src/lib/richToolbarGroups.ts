/**
 * The rich editor's toolbar groups, mirroring RichEditor::defaultToolbarButtons() including its
 * attachFiles and mergeTags conditionals. Absent means the default; an empty array means no
 * toolbar, a real state core serializes. Kept apart from the toolbar's data so the on demand
 * editor's placeholder can draw the same rows without loading it.
 */
export function richToolbarGroups(toolbarButtons: string[][] | undefined, hasAttachments: boolean, hasMergeTags: boolean): string[][] {
    if (toolbarButtons !== undefined) {
        return toolbarButtons;
    }

    return [
        ["bold", "italic", "underline", "strike", "subscript", "superscript", "link"],
        ["h2", "h3"],
        ["alignStart", "alignCenter", "alignEnd"],
        ["blockquote", "codeBlock", "bulletList", "orderedList"],
        ["table", ...(hasAttachments ? ["attachFiles"] : []), ...(hasMergeTags ? ["mergeTags"] : [])],
        ["undo", "redo"],
    ];
}
