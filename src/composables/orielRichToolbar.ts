import { computed, type ComputedRef } from "vue";
import { TABLE_TOOLS } from "@/lib/richToolbarData";

/** What the rich editor's toolbar reads from its props. */
export interface RichToolbarProps {
    toolbarButtons?: string[][];
    textColors?: Record<string, unknown>;
}

/** The editor state the toolbar derives from but does not own. */
export interface RichToolbarState {
    hasAttachments: ComputedRef<boolean>;
    hasMergeTags: ComputedRef<boolean>;
    openPanel: () => string | null;
}

/** The rich editor's toolbar groups, button labels, panel flags and the table and colour gates. */
export function useOrielRichToolbar(props: RichToolbarProps, t: (key: string) => string, state: RichToolbarState) {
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
            ["table", ...(state.hasAttachments.value ? ["attachFiles"] : []), ...(state.hasMergeTags.value ? ["mergeTags"] : [])],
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
            ...(state.hasMergeTags.value ? { mergeTags: state.openPanel() === "mergeTags" } : {}),
            ...(groups.value.flat().includes("textColor") ? { textColor: state.openPanel() === "textColor" } : {}),
            ...(groups.value.flat().includes("grid") ? { grid: state.openPanel() === "grid" } : {}),
        };

        return Object.keys(panels).length === 0 ? undefined : panels;
    });

    const hasTextColors = computed(() => groups.value.flat().includes("textColor") && Object.keys(props.textColors ?? {}).length > 0);

    return { groups, buttonLabels, canReachTable, expandedButtons, hasTextColors };
}
