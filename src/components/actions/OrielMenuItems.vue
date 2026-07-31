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
import type { OrielNode } from "@/protocol";

// The body of a menu, extracted so the row-action group and the toolbar's bulk
// actions menu share one reading of the node tree instead of two copies that
// drifted (ADR-0016 internal decomposition: never registered, never exported).
//
// It is RECURSIVE, which is the whole reason it exists. ADR-0050 D3 made a
// nested action-group a real submenu and D3a left its depth unbounded, so the
// menu body can no longer be a two-level loop the way the labelled-section
// reading allowed.
//
// Three readings of a child:
//   - a leaf action        -> a menu item
//   - a nested group       -> a submenu (DropdownMenuSub), named by its label
//   - a nested group with
//     `dropdown: false`    -> its children spliced into THIS menu, unlabelled,
//                             fenced by separators (v5's own flatten, D3b)
//
// The submenu arrives on reka's own primitives rather than a hand-rolled
// flyout, which is where its keyboard model comes from: ArrowRight to enter,
// ArrowLeft and Escape to leave, focus returning to the trigger, and
// role="menu"/"menuitem" throughout. v5 has none of that (its nested group is a
// click-only plain button with no ARIA roles and no arrow-key handling
// anywhere), so this is parity's floor being exceeded deliberately, per ADR-0050
// D4. The chevron on the trigger comes from the vendored SubTrigger.
const props = defineProps<{
    nodes: OrielNode[];
    // Which leaf type this menu's items are. The two menus carry different leaf
    // types over the identical group structure, and naming it keeps an unknown
    // child from silently rendering as an item.
    leafType: "action" | "bulk-action";
}>();

const emit = defineEmits<{ select: [node: OrielNode] }>();

function actionProps(node: OrielNode): OrielActionProps {
    return (node.props ?? {}) as OrielActionProps;
}

function itemVariant(node: OrielNode): "default" | "destructive" {
    return actionProps(node).color === "danger" ? "destructive" : "default";
}

function isGroup(node: OrielNode): boolean {
    return node.type === "action-group";
}

// A flattened group is the only child that needs fencing now. A submenu is a
// single item and reads as one, so it takes no separator; before ADR-0050 this
// rule keyed off "is a section", which every nested group was.
function isFlattened(node: OrielNode): boolean {
    return isGroup(node) && node.props?.dropdown === false;
}

// One separator per boundary: a separator sits before a child when it, or the
// child before it, is a flattened block, which yields a single divider at each
// edge without doubling between two adjacent blocks.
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

        <!-- A flattened group contributes its children to this menu and nothing
        of its own: no heading, matching v5, which appends the child actions as a
        bare divided block. Its children recurse, so a group inside a flattened
        block is still a submenu. -->
        <OrielMenuItems
            v-if="isFlattened(node)"
            :nodes="children(node)"
            :leaf-type="props.leafType"
            @select="emit('select', $event)"
        />

        <DropdownMenuSub v-else-if="isGroup(node)">
            <DropdownMenuSubTrigger class="whitespace-nowrap">
                {{ actionProps(node).label }}
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
                <!-- w-auto for the same reason the root content carries it: the
                vendored default locks the panel to its trigger's width and clips
                wider labels. -->
                <DropdownMenuSubContent class="w-auto">
                    <OrielMenuItems
                        :nodes="children(node)"
                        :leaf-type="props.leafType"
                        @select="emit('select', $event)"
                    />
                </DropdownMenuSubContent>
            </DropdownMenuPortal>
        </DropdownMenuSub>

        <DropdownMenuItem
            v-else-if="node.type === props.leafType"
            class="whitespace-nowrap"
            :variant="itemVariant(node)"
            :disabled="Boolean(actionProps(node).disabled)"
            @select="emit('select', node)"
        >
            {{ actionProps(node).label }}
        </DropdownMenuItem>
    </template>
</template>
