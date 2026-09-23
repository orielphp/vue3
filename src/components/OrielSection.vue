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

// The section reads each child's columnSpan off the raw wire node (its
// content is a grid context), so it renders its own subtree.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

// `contained` defaults to true: the wire omits it at that default and emits
// false when an author turns the surface off, the same shape `native` and
// `inline` already use. Vue casts an ABSENT boolean prop to false, so the
// default has to be restored here or every section renders uncontained.
const props = withDefaults(defineProps<{
    heading?: string;
    description?: string;
    collapsible?: boolean;
    collapsed?: boolean;
    persistCollapsed?: boolean;
    columns?: number | Record<string, unknown>;
    /** The container chrome (ADR-0086). */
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
// ADR-0099: the content is withheld on this response and follows on view.
const withheld = computed(() => props.node.props?.withheld !== undefined);
const aside = computed<OrielNode[]>(() => props.node.slots?.aside ?? []);
const footer = computed<OrielNode[]>(() => props.node.slots?.footer ?? []);
const afterHeader = computed<OrielNode[]>(() => props.node.slots?.["after-header"] ?? []);

const isContained = computed(() => props.contained);

/**
 * A section with no surface of its own (ADR-0086, v5's `contained(false)`):
 * the card's fill, ring, rounding and inline padding all go, and what is left
 * is the heading and content stacked on the page. The vendored card keeps its
 * vertical rhythm, which is what stops an uncontained section from collapsing
 * onto the block above it.
 */
const cardClass = computed(() =>
    cn(
        isContained.value
            ? [props.compact ? "rounded-lg" : "", props.secondary ? "bg-muted/40" : ""]
            : "overflow-visible rounded-none bg-transparent ring-0",
    ),
);

/** Compact is the vendored card's own `sm` size, not a second padding scale. */
const cardSize = computed(() => (props.compact === true ? "sm" : undefined));

const edgeClass = computed(() => (isContained.value ? "" : "px-0"));

// The collapse trigger's accessible name is the heading itself (ADR-0028 L5),
// so a heading-less section cannot offer a nameable trigger and ignores the
// collapse flags rather than shipping an unnamed button. A childless section
// has nothing to collapse (and no content element for aria-controls to name).
const wantsCollapse = props.collapsible === true || props.collapsed === true;

if (wantsCollapse && !props.heading) {
    console.warn("[oriel] A collapsible section needs a heading to name its trigger; ignoring the collapse flags.");
}

const isCollapsible = computed(() => wantsCollapse && !!props.heading && children.value.length > 0);

/**
 * The persistence identity (ADR-0032 P1): the node key when the author set one,
 * else the heading, hashed with the page path. The same derivation shape as the
 * column manager's tableId and for the same reason: the preference belongs to
 * this section on this page, not to every section sharing a heading.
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

/** The section's declared open state, before anything stored is considered. */
function declaredOpen(): boolean {
    return props.collapsed !== true;
}

/**
 * Sanitize on load: this key may only hold one of two booleans, so any other
 * shape (a stale payload, a hand-edited value, another app's collision) is
 * dropped rather than coerced, and the declared collapsed() default applies.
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

// Synchronous so a reload sees the write, matching the column manager.
watch(open, (value) => {
    if (!hasStorage() || !persists.value) {
        return;
    }

    try {
        // The declared state clears the key rather than storing it, so an
        // untouched section leaves no trace and a later change to collapsed() is
        // respected instead of being overridden by a stale preference.
        if (value === declaredOpen()) {
            window.localStorage.removeItem(storageKey.value);

            return;
        }

        window.localStorage.setItem(storageKey.value, JSON.stringify(!value));
    } catch {
        // A private-mode or quota failure leaves the in-memory state intact;
        // the preference simply does not survive the reload.
    }
}, { flush: "sync" });

// The second consumer of the T2 mechanism (ADR-0032 T2): a collapsed section
// hides a validation failure exactly as an inactive tab does, and
// persistCollapsed() makes it hide across visits. There is one region here, so
// revealing it just means opening it.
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
    <Card :data-size="cardSize" :class="cardClass">
        <!--
            The header is a flex ROW rather than the vendored card's own grid
            (ADR-0086). v5 lays a section header out the same way — icon, then a
            text container, then the after-header region — and the card's grid
            has two columns, which cannot seat an icon beside a title-plus-
            description block without a third.

            The icon sits OUTSIDE the collapse trigger, which is the structural
            half of ADR-0028 L5: the trigger's accessible name is computed from
            its own text content, so an icon that is never inside it cannot
            change that name whatever its aria state. It carries aria-hidden as
            well, because it is decorative in its own right.
        -->
        <CardHeader
            v-if="heading || description || icon || afterHeader.length > 0"
            :class="cn('flex flex-row items-start gap-3', edgeClass)"
        >
            <OrielContainerIcon :icon="icon" :color="iconColor" :size="iconSize" class="mt-0.5" />
            <div v-if="heading || description" class="grid min-w-0 flex-1 gap-1">
                <CardTitle v-if="heading">
                    <h2 v-if="!isCollapsible">{{ heading }}</h2>
                    <h2 v-else>
                        <button
                            type="button"
                            :class="[
                                'flex w-full items-center gap-2 text-left',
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
                                :class="open ? '' : '-rotate-90'"
                                aria-hidden="true"
                            />
                        </button>
                    </h2>
                </CardTitle>
                <CardDescription v-if="description">{{ description }}</CardDescription>
            </div>
            <div
                v-if="afterHeader.length > 0"
                class="flex shrink-0 items-center gap-2 self-center"
                data-oriel-section-after-header
            >
                <OrielNodeRenderer v-for="child in afterHeader" :key="child.key" :node="child" />
            </div>
        </CardHeader>
        <CardContent v-if="children.length > 0 || withheld" v-show="open" :id="contentId" :class="edgeClass">
            <!--
                The aside sits beside the content from md up and stacks below it
                (ADR-0032 P3). The section's own columns() grid governs the
                content region alone, so the two never compete for one axis.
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
            v-if, not the content region's v-show. The vendored card reads
            has-data-[slot=card-footer]:pb-0 and hands its bottom padding to the
            footer, and :has() answers on DOM presence, which display:none does
            not change: a collapsed section kept a footer that contributed no
            height while the card kept no padding, so the heading sat flush on
            the bottom edge. Presence has to mean visible here. The content
            region stays on v-show for the opposite reason, since its fields
            keep local state and their errors have to stay renderable for the
            ADR-0032 T2 reveal; a footer holds supplementary chrome, so
            remounting it costs nothing.
        -->
        <!--
            `block` overrides the vendored footer's own `flex items-center`,
            for the reason the callout's footer is a grid: a lone aligned
            `Flex` has to span the region or its alignment has no room.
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
