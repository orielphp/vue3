<script setup lang="ts">
import { Copy } from "@lucide/vue";
import { computed } from "vue";
import OrielEntryFrame from "@/components/entries/OrielEntryFrame.vue";
import { Button } from "@/components/ui/button";
import { useOrielClipboard } from "@/composables/orielClipboard";
import type { OrielNode } from "@/protocol";

defineOptions({ inheritAttrs: false, orielReceivesNode: true });

/**
 * Syntax-highlighted code: the one adapter that renders a prop as markup, because highlighting
 * happens on the server, as in v5, through the same library.
 *
 * This is one of three `v-html` sites in `src/**` outside the vendored tree (the others are `table/OrielTableCell.vue` and the markdown editor's server preview). `value.html` is markup core
 * generated from the record's state with phiki, which escapes every token and emits only `<pre>`,
 * `<span>`, `class` and `style`. It is not an author HTML passthrough: nothing on `CodeEntry`
 * accepts markup, and this is the only node type whose renderer treats a prop this way.
 *
 * Both themes arrive in the same markup, light as inline styles and dark as `--phiki-dark-*`
 * custom properties, swapped by CSS in `styles/oriel.css`.
 */
const props = defineProps<{
    /** The raw wire node, for its extra-content slots. */
    node?: OrielNode;
    label: string;
    hiddenLabel?: boolean;
    inlineLabel?: boolean;
    /** `{ code, html }`, or null when the state is blank and the placeholder shows. */
    value?: { code?: string; html?: string } | null;
    placeholder?: string;
    align?: string;
    // url() and action() ship on every entry.
    url?: string;
    urlInNewTab?: boolean;
    action?: OrielNode;
    /**
     * Forwarded to `OrielEntryFrame`'s `<dl>` only, never read here: this adapter's one `v-html`
     * sink is the server-generated `value.html`, unrelated to this author-supplied bag.
     */
    extraEntryWrapperAttributes?: Record<string, unknown>;
    /** The base `extraAttributes()`, bound on the frame's value element. */
    extraAttributes?: Record<string, unknown>;
    copyable?: boolean;
    copyMessage?: string;
    copyLabel?: string;
    copyFailedLabel?: string;
}>();

const html = computed<string | undefined>(() => props.value?.html);
const code = computed<string>(() => props.value?.code ?? "");
const blank = computed<boolean>(() => html.value === undefined || html.value === "");

const copyTriggerLabel = computed<string>(() => (props.copyLabel ?? "Copy :label").replace(":label", props.label));

// The raw code, never the markup: a reader copying a snippet wants the snippet, not the
// highlighter's spans.
const clipboard = useOrielClipboard({
    value: () => code.value,
    message: () => props.copyMessage,
    failedLabel: () => props.copyFailedLabel ?? "Could not copy to the clipboard.",
});
</script>

<template>
    <OrielEntryFrame
        :slots="node?.slots"
        :label="label"
        :hidden-label="hiddenLabel"
        :inline-label="inlineLabel"
        :blank="blank"
        :placeholder="placeholder"
        :align="align"
        :url="url"
        :url-in-new-tab="urlInNewTab"
        :action="action"
        :extra-entry-wrapper-attributes="extraEntryWrapperAttributes"
        :extra-attributes="extraAttributes"
    >
        <div class="relative" data-slot="code-entry">
            <!--
              Server-generated highlighter markup over the record's own state, escaped by phiki;
              see the script block.
            -->
            <!--
              tabindex="0" because this element is the scroll container (see styles/oriel.css):
              axe fails a scrollable region with no keyboard access, and the highlighter's <pre>
              cannot be given one from here.
            -->
            <!-- eslint-disable-next-line vue/no-v-html -->
            <div class="oriel-code min-w-0 text-sm" tabindex="0" v-html="html" />

            <Button
                v-if="copyable && !blank"
                type="button"
                variant="outline"
                size="icon-sm"
                class="absolute end-2 top-2"
                :aria-label="copyTriggerLabel"
                data-oriel-code-copy
                @click="clipboard.copy()"
            >
                <Copy class="size-3.5" aria-hidden="true" />
            </Button>
        </div>
    </OrielEntryFrame>
</template>
