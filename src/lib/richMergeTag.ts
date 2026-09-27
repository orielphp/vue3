/**
 * v5's `mergeTag` node. Stored as `<span data-type="mergeTag" data-id="…"></span>` with no label,
 * as v5 stores it: the editor draws the label through a node view, and the server replaces the span
 * with a value on display. Tiptap is an optional peer, so its constructors arrive as arguments.
 */
export const MERGE_TAG = "mergeTag";

export const MERGE_TAG_DRAG_TYPE = "application/x-oriel-merge-tag";

export interface MergeTagItem {
    id: string;
    label: string;
}

type Attributes = Record<string, unknown>;

interface ResolvedPosLike {
    index(): number;
    parent: { canReplaceWith(from: number, to: number, type: unknown): boolean };
}

interface StateLike {
    doc: { resolve(pos: number): ResolvedPosLike; nodesBetween(from: number, to: number, visit: (node: PmNodeLike, pos: number) => boolean | void): void };
    schema: { nodes: Record<string, { create(attributes: Attributes): unknown }> };
    selection: { empty: boolean; anchor: number; $to: { nodeAfter: { text?: string } | null } };
    tr: { insert(pos: number, node: unknown): unknown; insertText(text: string, from: number, to: number): unknown };
}

interface PmNodeLike {
    attrs: Attributes;
    nodeSize: number;
    type: { name: string };
}

interface ViewLike {
    state: StateLike;
    dom: HTMLElement;
    posAtCoords(coords: { left: number; top: number }): { pos: number } | null;
    dispatch(tr: unknown): void;
}

interface EditorLike {
    view: ViewLike;
    commands: { command(apply: (props: { tr: StateLike["tr"]; state: StateLike }) => boolean): boolean };
    chain(): {
        focus(): ReturnType<EditorLike["chain"]>;
        insertContentAt(range: { from: number; to: number }, content: unknown): ReturnType<EditorLike["chain"]>;
        run(): boolean;
    };
}

export interface SuggestionProps {
    items: MergeTagItem[];
    command(item: MergeTagItem): void;
    mount(element: HTMLElement): () => void;
}

/** The adapter's side of the `{{` list: it owns the markup and the keyboard model. */
export interface MergeTagSuggestionRenderer {
    onStart(props: SuggestionProps): void;
    onUpdate(props: SuggestionProps): void;
    onKeyDown(event: KeyboardEvent): boolean;
    onExit(): void;
}

export interface MergeTagDependencies {
    Node: { create(config: Record<string, unknown>): unknown };
    mergeAttributes(...attributes: Attributes[]): Attributes;
    Plugin: new (spec: Record<string, unknown>) => unknown;
    PluginKey: new (name: string) => unknown;
    Suggestion(options: Record<string, unknown>): unknown;
}

/** v5's filter: the id or the label, whitespace ignored, case-insensitive. */
export function filterMergeTags(tags: Record<string, string>, query: string): MergeTagItem[] {
    const needle = query.toLowerCase();

    return Object.entries(tags)
        .filter(([id, label]) =>
            [id, label].some((candidate) => candidate.toLowerCase().replace(/\s/g, "").includes(needle)),
        )
        .map(([id, label]) => ({ id, label }));
}

function acceptsMergeTag(state: StateLike, pos: number): boolean {
    const $pos = state.doc.resolve(pos);

    return $pos.parent.canReplaceWith($pos.index(), $pos.index(), state.schema.nodes[MERGE_TAG]);
}

export function createMergeTag(
    dependencies: MergeTagDependencies,
    tags: () => Record<string, string>,
    renderer: MergeTagSuggestionRenderer,
    chipClass: string,
): unknown {
    const { Node, mergeAttributes, Plugin, PluginKey, Suggestion } = dependencies;
    // Own keys only: `in` and a bare lookup would take `constructor` or `__proto__` as declared.
    const declared = (id: string): boolean => Object.hasOwn(tags(), id);
    const labelFor = (id: unknown): string => (typeof id === "string" ? (declared(id) ? tags()[id]! : id) : "");

    return Node.create({
        name: MERGE_TAG,
        group: "inline",
        inline: true,
        atom: true,
        selectable: false,

        addAttributes() {
            return {
                id: {
                    default: null,
                    parseHTML: (element: HTMLElement) => element.getAttribute("data-id"),
                    renderHTML: (attributes: Attributes) => (typeof attributes.id === "string" ? { "data-id": attributes.id } : {}),
                },
            };
        },

        parseHTML() {
            return [{ tag: `span[data-type="${MERGE_TAG}"]` }];
        },

        renderHTML({ HTMLAttributes }: { HTMLAttributes: Attributes }) {
            return ["span", mergeAttributes({ "data-type": MERGE_TAG }, HTMLAttributes)];
        },

        renderText({ node }: { node: PmNodeLike }) {
            return `{{ ${labelFor(node.attrs.id)} }}`;
        },

        addNodeView() {
            return ({ node }: { node: PmNodeLike }) => {
                const dom = document.createElement("span");
                dom.setAttribute("data-type", MERGE_TAG);
                dom.setAttribute("data-id", typeof node.attrs.id === "string" ? node.attrs.id : "");
                dom.setAttribute("contenteditable", "false");
                dom.className = chipClass;

                const brace = (text: string) => {
                    const span = document.createElement("span");
                    span.setAttribute("aria-hidden", "true");
                    span.className = "text-muted-foreground";
                    span.textContent = text;

                    return span;
                };

                dom.append(brace("{{ "), labelFor(node.attrs.id), brace(" }}"));

                return { dom };
            };
        },

        // v5: backspacing into a tag turns it back into `{{`, which reopens the list.
        addKeyboardShortcuts() {
            return {
                Backspace: () =>
                    (this as unknown as { editor: EditorLike }).editor.commands.command(({ tr, state }) => {
                        const { empty, anchor } = state.selection;

                        if (!empty) {
                            return false;
                        }

                        let found: { node: PmNodeLike; pos: number } | null = null;

                        state.doc.nodesBetween(anchor - 1, anchor, (node, pos) => {
                            if (node.type.name !== MERGE_TAG) {
                                return true;
                            }

                            found = { node, pos };

                            return false;
                        });

                        if (found === null) {
                            return false;
                        }

                        const { node, pos } = found as { node: PmNodeLike; pos: number };
                        tr.insertText("{{", pos, pos + node.nodeSize);

                        return true;
                    }),
            };
        },

        addProseMirrorPlugins() {
            const editor = (this as unknown as { editor: EditorLike }).editor;

            return [
                Suggestion({
                    editor,
                    char: "{{",
                    pluginKey: new PluginKey("orielMergeTagSuggestion"),
                    items: ({ query }: { query: string }) => filterMergeTags(tags(), query),
                    allow: ({ state, range }: { state: StateLike; range: { from: number } }) => acceptsMergeTag(state, range.from),
                    command: ({ editor: target, range, props }: { editor: EditorLike; range: { from: number; to: number }; props: MergeTagItem }) => {
                        // v5: swallow the space already after the caret, since the insert adds one.
                        if (target.view.state.selection.$to.nodeAfter?.text?.startsWith(" ")) {
                            range.to += 1;
                        }

                        target
                            .chain()
                            .focus()
                            .insertContentAt(range, [
                                { type: MERGE_TAG, attrs: { id: props.id } },
                                { type: "text", text: " " },
                            ])
                            .run();
                    },
                    render: () => ({
                        onStart: (props: SuggestionProps) => renderer.onStart(props),
                        onUpdate: (props: SuggestionProps) => renderer.onUpdate(props),
                        onKeyDown: ({ event }: { event: KeyboardEvent }) => renderer.onKeyDown(event),
                        onExit: () => renderer.onExit(),
                    }),
                }),
                new Plugin({
                    props: {
                        // Only Oriel's merge tag drag, and only a tag this field declares.
                        handleDrop(view: ViewLike, event: DragEvent) {
                            const id = event.dataTransfer?.getData(MERGE_TAG_DRAG_TYPE);

                            if (!id || !declared(id)) {
                                return false;
                            }

                            event.preventDefault();

                            const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;

                            if (pos === undefined || !acceptsMergeTag(view.state, pos)) {
                                return true;
                            }

                            view.dispatch(view.state.tr.insert(pos, view.state.schema.nodes[MERGE_TAG]!.create({ id })));

                            return true;
                        },
                    },
                }),
            ];
        },
    });
}
