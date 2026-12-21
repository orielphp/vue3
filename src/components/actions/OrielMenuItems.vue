<script setup lang="ts">
import {
    DropdownMenuItem,
    DropdownMenuPortal,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import type { OrielActionProps } from "@/composables/orielAction";
import { textColor } from "@/lib/colorVariant";
import { customColorClass } from "@/lib/customColor";
import { resolveIcon } from "@/lib/iconRegistry";
import type { OrielNode } from "@/protocol";
import OrielActionTooltip from "./OrielActionTooltip.vue";

// The body of a menu, shared by the row-action group and the toolbar's bulk-actions menu so they
// read the node tree one way. Internal: never registered, never exported.
//
// Recursive, since a nested action group is a real submenu of unbounded depth. Three readings of a
// child:
//     a leaf action      -> a menu item
//     a nested group     -> a submenu (DropdownMenuSub), named by its label
//     a nested group with
//     `dropdown: false`  -> its children spliced into this menu, unlabelled,
//                           fenced by separators (v5's flatten)
//
// The submenu uses reka's primitives, so its keyboard model is ArrowRight to enter, ArrowLeft and
// Escape to leave, focus returning to the trigger, and role="menu" and "menuitem" throughout. v5's
// nested group is a click-only button with no ARIA roles or arrow keys, so this deliberately
// exceeds v5. The trigger's chevron comes from the vendored SubTrigger.
const props = defineProps<{
    nodes: OrielNode[];
    // Which leaf type this menu's items are. The two menus carry different leaves over the same
    // group structure, and naming it keeps an unknown child from silently rendering as an item.
    leafType: "action" | "bulk-action";
}>();

const emit = defineEmits<{ select: [node: OrielNode] }>();

function actionProps(node: OrielNode): OrielActionProps {
    return (node.props ?? {}) as OrielActionProps;
}

// A menu row draws an action's or a submenu's icon and an action's tooltip, as v5's dropdown item
// does; an item's size, icon position and icon button are a button's, and a row has none. A
// submenu trigger keeps its own open state on data-state, which a tooltip trigger would take over.
function iconOf(node: OrielNode) {
    const icon = actionProps(node).icon;

    return icon === undefined ? null : resolveIcon(icon);
}

function itemVariant(node: OrielNode): "default" | "destructive" {
    return actionProps(node).color === "danger" ? "destructive" : "default";
}

// v5 tints a grouped item by its colour; the icon inherits it. Gray and an unset colour keep the
// menu's foreground (v5's gray item), and danger rides the destructive variant. Focus inks the item
// with the accent foreground, as for any item.
function itemTint(node: OrielNode): string | undefined {
    const color = actionProps(node).color;

    // An explicit primary reaches a menu item only (core sends it for a grouped action); elsewhere primary is the default and inherits.
    if (color === "primary") {
        return "text-primary";
    }

    return color === "success" || color === "warning" || color === "info" || (color !== undefined && customColorClass(color) !== undefined) ? textColor(color, "menu item") : undefined;
}

function isGroup(node: OrielNode): boolean {
    return node.type === "action-group";
}

// A flattened group is the only child needing a fence; a submenu is a single item and takes no
// separator.
function isFlattened(node: OrielNode): boolean {
    return isGroup(node) && node.props?.dropdown === false;
}

// One separator per boundary: before a child when it or the child before it is a flattened block,
// giving one divider at each edge without doubling between two adjacent blocks.
function needsSeparatorBefore(index: number): boolean {
    if (index === 0) {
        return false;
    }

    return isFlattened(props.nodes[index]!) || isFlattened(props.nodes[index - 1]!);
}

function children(node: OrielNode): OrielNode[] {
    return node.children ?? [];
}
</script>

<template>
    <template v-for="(node, index) in props.nodes" :key="node.key ?? `entry-${index}`">
        <DropdownMenuSeparator v-if="needsSeparatorBefore(index)" />

        <!--
          A flattened group contributes its children and nothing of its own, no heading, as v5
          appends them as a bare divided block. Its children recurse, so a group inside a
          flattened block is still a submenu.
        -->
        <OrielMenuItems
            v-if="isFlattened(node)"
            :nodes="children(node)"
            :leaf-type="props.leafType"
            @select="emit('select', $event)"
        />

        <DropdownMenuSub v-else-if="isGroup(node)">
            <DropdownMenuSubTrigger class="whitespace-nowrap [&>svg:last-child]:ml-0 [&>svg:last-child]:ms-auto" v-bind="actionProps(node).extraAttributes">
                <component :is="iconOf(node)" v-if="iconOf(node)" aria-hidden="true" data-slot="action-icon" />
                {{ actionProps(node).label }}
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
                <!--
                  w-auto, as on the root content: the vendored default locks the panel to its
                  trigger's width and clips wider labels.
                -->
                <DropdownMenuSubContent class="w-auto">
                    <OrielMenuItems
                        :nodes="children(node)"
                        :leaf-type="props.leafType"
                        @select="emit('select', $event)"
                    />
                </DropdownMenuSubContent>
            </DropdownMenuPortal>
        </DropdownMenuSub>

        <OrielActionTooltip v-else-if="node.type === props.leafType" :text="actionProps(node).tooltip">
            <DropdownMenuItem
                v-bind="actionProps(node).extraAttributes"
                :class="['whitespace-nowrap', itemTint(node)]"
                :variant="itemVariant(node)"
                :disabled="Boolean(actionProps(node).disabled)"
                @select="emit('select', node)"
            >
                <component :is="iconOf(node)" v-if="iconOf(node)" aria-hidden="true" data-slot="action-icon" />
                {{ actionProps(node).label }}
            </DropdownMenuItem>
        </OrielActionTooltip>
    </template>
</template>
