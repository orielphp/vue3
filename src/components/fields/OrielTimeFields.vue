<script setup lang="ts">
/**
 * The vendored (non-native) time control shared by OrielTimePicker and OrielDateTimePicker: an
 * hour, a minute and, when shown, a second input over one wire value. Internal, never registered
 * or exported.
 *
 * It holds no state: every input reads its unit from the value it was given and writes the whole
 * recomposed value back, so nothing needs resyncing when the value changes underneath (a prefill,
 * a reactive patch, a reset).
 *
 * Each input's accessible name is composed from the field's label ("Appointment hour"): a bare
 * "Hour" would leave three unnamed numbers per temporal field, and one field label cannot name
 * three controls.
 */
import { computed } from "vue";
import { Input } from "@/components/ui/input";
import type { TimeParts } from "@/lib/temporalFields";
import { composeTime, splitTime } from "@/lib/temporalFields";

const props = defineProps<{
    /**
     * The stored time, `H:i:s` or `H:i`, or "" for none. Optional because a field's value is
     * undefined until the form seeds it, and a warning would fire on every standalone mount.
     */
    modelValue?: string;
    /** Whether the seconds input renders, already resolved by the parent field. */
    seconds: boolean;
    /**
     * Whether the composed value carries seconds, separate from `seconds`: core lets a field hide
     * the unit and still store it (what a MySQL `TIME` column wants from a control editing to the
     * minute), so two boxes may owe three components.
     */
    storeSeconds: boolean;
    hoursStep?: number;
    minutesStep?: number;
    secondsStep?: number;
    disabled?: boolean;
    /** The enclosing field's label, composed into each input's accessible name. */
    fieldLabel?: string;
    invalid?: boolean;
}>();

const emit = defineEmits<{ "update:modelValue": [value: string] }>();

const parts = computed<TimeParts>(() => splitTime(props.modelValue));

function unitLabel(unit: string): string {
    return props.fieldLabel === undefined || props.fieldLabel === ""
        ? `${unit.charAt(0).toUpperCase()}${unit.slice(1)}`
        : `${props.fieldLabel} ${unit}`;
}

function toUnit(raw: string | number): number | undefined {
    const parsed = typeof raw === "number" ? raw : Number.parseInt(raw, 10);

    return Number.isFinite(parsed) ? parsed : undefined;
}

function write(next: TimeParts): void {
    emit("update:modelValue", composeTime(next, props.storeSeconds));
}

const hour = computed({
    get: () => parts.value.hour ?? "",
    set: (raw: string | number) => write({ ...parts.value, hour: toUnit(raw) }),
});

const minute = computed({
    get: () => parts.value.minute ?? "",
    set: (raw: string | number) => write({ ...parts.value, minute: toUnit(raw) }),
});

const second = computed({
    get: () => parts.value.second ?? "",
    set: (raw: string | number) => write({ ...parts.value, second: toUnit(raw) }),
});
</script>

<template>
    <div data-slot="time-fields" class="flex items-center gap-1">
        <Input
            v-model="hour"
            type="number"
            class="w-16"
            min="0"
            max="23"
            :step="hoursStep"
            placeholder="HH"
            :disabled="disabled"
            :aria-label="unitLabel('hour')"
            :aria-invalid="invalid ? true : undefined"
        />
        <span aria-hidden="true" class="text-muted-foreground">:</span>
        <Input
            v-model="minute"
            type="number"
            class="w-16"
            min="0"
            max="59"
            :step="minutesStep"
            placeholder="MM"
            :disabled="disabled"
            :aria-label="unitLabel('minute')"
            :aria-invalid="invalid ? true : undefined"
        />
        <template v-if="seconds">
            <span aria-hidden="true" class="text-muted-foreground">:</span>
            <Input
                v-model="second"
                type="number"
                class="w-16"
                min="0"
                max="59"
                :step="secondsStep"
                placeholder="SS"
                :disabled="disabled"
                :aria-label="unitLabel('second')"
                :aria-invalid="invalid ? true : undefined"
            />
        </template>
    </div>
</template>
