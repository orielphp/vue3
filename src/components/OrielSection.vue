<script setup lang="ts">
import { ChevronDown } from "@lucide/vue";
import { computed, inject, ref, useId, watch } from "vue";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import OrielContainerIcon from "@/components/layout/OrielContainerIcon.vue";
import OrielGridContext from "@/components/layout/OrielGridContext";
import OrielWithheldContent from "@/components/region/OrielWithheldContent.vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { cn } from "@/lib/utils";
import type { ConcealableRegion } from "@/composables/orielConcealedErrors";
import { useConcealedErrors } from "@/composables/orielConcealedErrors";
import { hashString } from "@/lib/hashString";
import type { OrielNode } from "@/protocol";
import { defaultRegistry, registryKey } from "@/registry";

// The section reads each child's columnSpan off the raw node (its content is a grid context), so
// it renders its own subtree.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

// `contained` defaults to true and is emitted only as false. Vue casts an absent boolean prop to
// false, so the default is restored here.
const props = withDefaults(defineProps<{
    /** The base `extraAttributes()`: the author's bag, bound last on the card. */
    extraAttributes?: Record<string, unknown>;
    heading?: string;
    description?: string;
    collapsible?: boolean;
    collapsed?: boolean;
    persistCollapsed?: boolean;
    columns?: number | Record<string, unknown>;
    icon?: string;
    iconColor?: string;
    iconSize?: string;
    compact?: boolean;
    secondary?: boolean;
    divided?: boolean;
    /** Only ever false on the wire: `contained` is v5's default. */
    contained?: boolean;
    node: OrielNode;
}>(), { contained: true });

const children = computed<OrielNode[]>(() => props.node.children ?? []);
// The content is withheld on this response and follows on view.
const withheld = computed(() => props.node.props?.withheld !== undefined);
const aside = computed<OrielNode[]>(() => props.node.slots?.aside ?? []);
const footer = computed<OrielNode[]>(() => props.node.slots?.footer ?? []);
const afterHeader = computed<OrielNode[]>(() => props.node.slots?.["after-header"] ?? []);

const isContained = computed(() => props.contained);

/**
 * A section with no surface of its own: the card's fill, ring, rounding and inline padding go,
 * leaving the heading and content stacked on the page. The card keeps its vertical rhythm, so
 * an uncontained section does not collapse onto the block above.
 */
const cardClass = computed(() =>
    cn(
        isContained.value
            ? [props.compact ? "rounded-lg" : "", props.secondary ? "bg-muted/40" : ""]
            : "overflow-visible rounded-none bg-transparent ring-0",
    ),
);

/** Compact is the vendored card's `sm` size, not a second padding scale. */
const cardSize = computed(() => (props.compact === true ? "sm" : undefined));

const edgeClass = computed(() => (isContained.value ? "" : "px-0"));

// The collapse trigger's accessible name is the heading, so a heading-less section ignores the
// collapse flags rather than ship an unnamed button. A childless section has nothing to collapse,
// and no content element for aria-controls, unless its children are withheld and follow on view.
const wantsCollapse = props.collapsible === true || props.collapsed === true;

if (wantsCollapse && !props.heading) {
    console.warn("[oriel] A collapsible section needs a heading to name its trigger; ignoring the collapse flags.");
}

const isCollapsible = computed(() => wantsCollapse && !!props.heading && (children.value.length > 0 || withheld.value));

/**
 * The persistence identity: the node key when set, else the heading, hashed with the page path, as
 * the column manager's tableId is: the preference belongs to this section on this page, not every
 * section sharing a heading.
 */
const storageKey = computed(() => {
    const identity = props.node.key ?? props.heading ?? "";
    const path = typeof window !== "undefined" ? window.location.pathname : "";

    return `oriel:section:${hashString(`${path}::${identity}`)}`;
});

const persists = computed(() => props.persistCollapsed === true && isCollapsible.value);

function hasStorage(): boolean {
    return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function declaredOpen(): boolean {
    return props.collapsed !== true;
}

/**
 * Sanitized on load: the key may hold only a boolean, so any other shape (stale, hand-edited,
 * another app's collision) is dropped and the declared collapsed() default applies.
 */
function readPersisted(): boolean | null {
    if (!hasStorage() || !persists.value) {
        return null;
    }

    try {
        const raw = window.localStorage.getItem(storageKey.value);

        if (raw === null) {
            return null;
        }

        const parsed: unknown = JSON.parse(raw);

        return typeof parsed === "boolean" ? parsed : null;
    } catch {
        return null;
    }
}

function initialOpen(): boolean {
    if (!isCollapsible.value) {
        return true;
    }

    const persisted = readPersisted();

    return persisted === null ? declaredOpen() : !persisted;
}

const open = ref(initialOpen());
const contentId = useId();

// Synchronous so a reload sees the write, as in the column manager.
watch(open, (value) => {
    if (!hasStorage() || !persists.value) {
        return;
    }

    try {
        // The declared state clears the key rather than storing it, so an untouched section leaves
        // no trace and a later change to collapsed() is not overridden by a stale preference.
        if (value === declaredOpen()) {
            window.localStorage.removeItem(storageKey.value);

            return;
        }

        window.localStorage.setItem(storageKey.value, JSON.stringify(!value));
    } catch {
        // A private-mode or quota failure keeps the in-memory state; the preference just does not
        // survive a reload.
    }
}, { flush: "sync" });

// A collapsed section hides a validation failure as an inactive tab does, and persistCollapsed()
// hides it across visits, so it registers for reveal; with one region, revealing means opening it.
const injectedRegistry = inject(registryKey, undefined);

useConcealedErrors(
    (): ConcealableRegion[] => (isCollapsible.value ? [{ id: contentId, nodes: children.value }] : []),
    () => injectedRegistry?.value ?? defaultRegistry(),
    () => {
        open.value = true;
    },
);
</script>

<template>
    <Card :data-size="cardSize" :class="cardClass" v-bind="extraAttributes">
        <!--
          The header is a flex row rather than the vendored card's grid: v5 lays a section header
          out as icon, text container, then after-header region, and the card's two-column grid
          cannot seat an icon beside a title and description.

          The icon sits outside the collapse trigger, so the trigger's accessible name, computed
          from its own text, cannot change; the icon is aria-hidden as decoration too.
        -->
        <CardHeader
            v-if="heading || description || icon || afterHeader.length > 0"
            :class="cn('flex flex-row items-start gap-3', edgeClass)"
        >
            <OrielContainerIcon :icon="icon" :color="iconColor" :size="iconSize" class="mt-0.5" />
            <!--
              v5's wrapping header content: the title block keeps at least 16rem (its flex basis),
              so an after-header region that cannot fit beside it wraps below, at its own width,
              instead of squeezing the title. It reads the header's own width, so a narrow modal
              or grid column wraps as a phone does.
            -->
            <div
                v-if="heading || description || afterHeader.length > 0"
                class="flex min-w-0 flex-1 flex-wrap items-start gap-x-3 gap-y-2"
            >
                <div v-if="heading || description" class="grid min-w-0 shrink grow basis-64 gap-1">
                    <CardTitle v-if="heading">
                        <h2 v-if="!isCollapsible">{{ heading }}</h2>
                        <h2 v-else>
                            <button
                                type="button"
                                :class="[
                                    'flex w-full items-center gap-2 text-start',
                                    // With an after-header region beside it, a
                                    // chevron pushed to the trigger's far edge
                                    // lands in the middle of the header, orphaned
                                    // between the heading and the actions. It
                                    // hugs the heading instead, and the trigger
                                    // stays full width so the click target does.
                                    afterHeader.length > 0 ? 'justify-start' : 'justify-between',
                                ]"
                                :aria-expanded="open"
                                :aria-controls="contentId"
                                @click="open = !open"
                            >
                                {{ heading }}
                                <ChevronDown
                                    class="size-4 shrink-0 transition-transform"
                                    :class="open ? '' : '-rotate-90 rtl:rotate-90'"
                                    aria-hidden="true"
                                />
                            </button>
                        </h2>
                    </CardTitle>
                    <CardDescription v-if="description">{{ description }}</CardDescription>
                </div>
                <div
                    v-if="afterHeader.length > 0"
                    class="flex max-w-full shrink-0 items-center gap-2 self-center"
                    data-oriel-section-after-header
                >
                    <OrielNodeRenderer v-for="child in afterHeader" :key="child.key" :node="child" />
                </div>
            </div>
        </CardHeader>
        <CardContent v-if="children.length > 0 || withheld" v-show="open" :id="contentId" :class="edgeClass">
            <!--
              The aside sits beside the content from md up and stacks below it. The section's
              columns() grid governs the content region alone, so the two never compete for one
              axis.
            -->
            <div v-if="aside.length > 0" class="flex flex-col gap-4 md:flex-row md:items-start">
                <div class="w-full flex-1">
                    <OrielWithheldContent v-if="withheld" :node="props.node" />
                    <OrielGridContext v-else :nodes="children" :columns="props.columns" :default-columns="1" :divided="divided" />
                </div>
                <div class="w-full md:max-w-xs" data-oriel-section-aside>
                    <OrielNodeRenderer v-for="child in aside" :key="child.key" :node="child" />
                </div>
            </div>
            <OrielWithheldContent v-else-if="withheld" :node="props.node" />
            <OrielGridContext v-else :nodes="children" :columns="props.columns" :default-columns="1" :divided="divided" />
        </CardContent>
        <!--
          v-if, not the content region's v-show: the vendored card reads
          has-data-[slot=card-footer]:pb-0 and hands its bottom padding to the footer, and :has()
          answers on DOM presence, which display:none does not change, so a collapsed section
          would keep a zero-height footer and no padding, its heading flush on the bottom edge.
          The content region stays on v-show because its fields keep local state and their errors
          must stay renderable for reveal; a footer holds only chrome.
        -->
        <!--
          `block` overrides the vendored footer's `flex items-center`, as the callout's footer is
          a grid: a lone aligned `Flex` must span the region or its alignment has no room.
        -->
        <CardFooter
            v-if="footer.length > 0 && open"
            :class="cn('block', isContained ? '' : 'rounded-none bg-transparent px-0')"
            data-oriel-section-footer
        >
            <OrielNodeRenderer v-for="child in footer" :key="child.key" :node="child" />
        </CardFooter>
    </Card>
</template>
