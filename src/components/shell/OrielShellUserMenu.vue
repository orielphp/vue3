<script setup lang="ts">
import { Link, router } from "@inertiajs/vue3";
import { LogOut, Monitor, Moon, Sun } from "@lucide/vue";
import { computed, ref } from "vue";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { resolveIcon } from "@/lib/iconRegistry";

/** The signed in reader the shell's user menu names, v5's user menu and `userMenuItems()`. */
export interface OrielShellUser {
    name: string;
    avatarUrl?: string;
    /** The application's own items, drawn between the theme choice and sign out. */
    items?: { label: string; url: string; icon?: string }[];
    /** Posted to on Sign out; absent draws no sign out. */
    signOutUrl?: string;
}

const props = defineProps<{
    user: OrielShellUser;
    appearance?: "light" | "dark" | "system";
    labels: { userMenu: string; theme: string; light: string; dark: string; system: string; signOut: string };
}>();

const emit = defineEmits<{ select: [appearance: "light" | "dark" | "system"] }>();

const open = ref(false);

// v5's default avatar draws the name's initials.
const initials = computed(() =>
    props.user.name
        .split(/\s+/)
        .filter((part) => part !== "")
        .slice(0, 2)
        .map((part) => part.charAt(0).toUpperCase())
        .join(""),
);

const themes = [
    { value: "light", icon: Sun },
    { value: "dark", icon: Moon },
    { value: "system", icon: Monitor },
] as const;

function choose(value: unknown): void {
    if (value === "light" || value === "dark" || value === "system") {
        emit("select", value);
    }
}

function signOut(): void {
    if (props.user.signOutUrl !== undefined) {
        router.post(props.user.signOutUrl);
    }
}
</script>

<template>
    <DropdownMenu v-model:open="open">
        <DropdownMenuTrigger as-child>
            <Button variant="ghost" size="icon" class="size-9 rounded-full" :aria-label="`${labels.userMenu}: ${user.name}`" data-slot="shell-user-menu-trigger">
                <img v-if="user.avatarUrl !== undefined" :src="user.avatarUrl" alt="" class="size-8 rounded-full object-cover">
                <span v-else class="bg-muted text-foreground flex size-8 items-center justify-center rounded-full text-xs font-medium" aria-hidden="true" data-slot="shell-user-initials">{{ initials }}</span>
            </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-56" data-slot="shell-user-menu">
            <DropdownMenuLabel class="truncate">{{ user.name }}</DropdownMenuLabel>
            <template v-if="appearance !== undefined">
                <DropdownMenuSeparator />
                <DropdownMenuRadioGroup :model-value="appearance" @update:model-value="choose">
                    <!-- Inside the group, so reka gives it the id the group's aria-labelledby names. -->
                    <DropdownMenuLabel class="text-muted-foreground text-xs font-normal">{{ labels.theme }}</DropdownMenuLabel>
                    <DropdownMenuRadioItem v-for="theme in themes" :key="theme.value" :value="theme.value" :data-appearance="theme.value">
                        <component :is="theme.icon" aria-hidden="true" />
                        {{ labels[theme.value] }}
                    </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
            </template>
            <template v-if="(user.items ?? []).length > 0">
                <DropdownMenuSeparator />
                <DropdownMenuItem v-for="item in user.items" :key="item.url" as-child>
                    <Link :href="item.url" data-slot="shell-user-menu-item">
                        <component :is="resolveIcon(item.icon)" v-if="item.icon !== undefined && resolveIcon(item.icon) !== null" aria-hidden="true" />
                        {{ item.label }}
                    </Link>
                </DropdownMenuItem>
            </template>
            <template v-if="user.signOutUrl !== undefined">
                <DropdownMenuSeparator />
                <DropdownMenuItem data-slot="shell-sign-out" @select="signOut">
                    <LogOut aria-hidden="true" />
                    {{ labels.signOut }}
                </DropdownMenuItem>
            </template>
        </DropdownMenuContent>
    </DropdownMenu>
</template>
