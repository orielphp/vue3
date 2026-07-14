<script setup lang="ts">
import { Card, CardContent, CardHeader } from "@/components/ui/card";

// No wire props on card; anything unknown arrives as attrs and must not
// leak onto the DOM.
defineOptions({ inheritAttrs: false });
</script>

<template>
    <Card>
        <CardHeader v-if="$slots.header">
            <slot name="header" />
        </CardHeader>
        <CardContent class="flex flex-col gap-4">
            <slot />
        </CardContent>
    </Card>
</template>
