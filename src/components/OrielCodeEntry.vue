<script setup lang="ts">
import { Copy } from "@lucide/vue";
import { computed } from "vue";
import OrielEntryFrame from "@/components/entries/OrielEntryFrame.vue";
import { Button } from "@/components/ui/button";
import { useOrielClipboard } from "@/composables/orielClipboard";
import type { OrielNode } from "@/protocol";

defineOptions({ inheritAttrs: false, orielReceivesNode: true });

/**
 * Syntax-highlighted code (ADR-0053 D1). The one adapter in this renderer that
 * renders a prop as MARKUP, and the reason is that the highlighting happens on the
 * server, where Filament v5 also does it, through the same library.
 *
 * THE TRUST STATEMENT, since this is the only `v-html` in `src/**` outside the
 * vendored tree. `value.html` is markup the core GENERATED from the record's own
 * state with phiki, which escapes every token's text and emits only `<pre>`,
 * `<span>`, `class` and `style`. It is not an author-supplied HTML passthrough:
 * nothing on `CodeEntry` accepts markup, and this is the only node type whose
 * renderer treats a prop this way. An SDUI server already decides every element on
 * the page, so what this bends is the protocol's own data-not-markup habit rather
 * than a privilege boundary, and it is bounded to this one prop on this one type.
 *
 * BOTH THEMES ARRIVE IN THE SAME MARKUP: the light one as inline styles and the
 * dark one as `--phiki-dark-*` custom properties. The swap is CSS, in
 * `styles/oriel.css`, so there is no client-side theme logic and no second render.
 */
const props = defineProps<{
    /** The raw wire node, for its extra-content slots (ADR-0081). */
    node?: OrielNode;
    label: string;
    hiddenLabel?: boolean;
    /** `{ code, html }`, or null when the state is blank and the placeholder shows. */
    value?: { code?: string; html?: string } | null;
    placeholder?: string;
    align?: string;
    // ADR-0036 E1: url()/action() ship on every entry, unconditionally.
    url?: string;
    urlInNewTab?: boolean;
    action?: OrielNode;
    /**
     * ADR-0085, forwarded to `OrielEntryFrame`'s own `<dl>` only. Never read here:
     * this adapter's one `v-html` sink is `value.html`, a server-generated and
     * phiki-escaped string, entirely unrelated to this author-supplied bag.
     */
    extraEntryWrapperAttributes?: Record<string, unknown>;
    copyable?: boolean;
    copyMessage?: string;
    copyLabel?: string;
    copyFailedLabel?: string;
}>();

const html = computed<string | undefined>(() => props.value?.html);
const code = computed<string>(() => props.value?.code ?? "");
const blank = computed<boolean>(() => html.value === undefined || html.value === "");

const copyTriggerLabel = computed<string>(() => (props.copyLabel ?? "Copy :label").replace(":label", props.label));

// The RAW code, never the markup: a reader copying a snippet wants the snippet,
// and the highlighter's spans would be noise in their editor.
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
        :blank="blank"
        :placeholder="placeholder"
        :align="align"
        :url="url"
        :url-in-new-tab="urlInNewTab"
        :action="action"
        :extra-entry-wrapper-attributes="extraEntryWrapperAttributes"
    >
        <div class="relative" data-slot="code-entry">
            <!-- ADR-0053 D1: server-GENERATED highlighter markup over the record's
            own state, escaped by phiki, and the only prop in this renderer treated as
            markup. The trust statement is in the script block above. -->
            <!-- tabindex="0" because this element is the SCROLL CONTAINER (see
            styles/oriel.css): axe fails a scrollable region with no keyboard access,
            and the highlighter's own <pre> cannot be given one from here. -->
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
