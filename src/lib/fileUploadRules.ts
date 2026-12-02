/* The upload field's pre-flight checks on a picked file, before anything is sent. */

import { imageRatio } from "@/lib/imageTransform";

export interface UploadRules {
    maxSize?: number;
    minSize?: number;
    acceptedFileTypes?: string[];
    image?: boolean;
}

export type RefusalText = (key: "too_large" | "too_small" | "wrong_type", replacements?: Record<string, string>) => string;

/** An accepted entry is an exact type or a family such as image/*. */
function matchesType(accepted: string[], type: string): boolean {
    return accepted.some((entry) => entry === type || (entry.endsWith("/*") && type.startsWith(entry.slice(0, -1))));
}

function humanSize(kilobytes: number): string {
    return kilobytes >= 1024 ? `${Math.round((kilobytes / 1024) * 10) / 10} MB` : `${kilobytes} KB`;
}

/**
 * The pre-flight refusal, an affordance rather than the enforcement: the app's endpoint validates
 * the same constraints before storing a byte, and this only spares the reader a round trip that
 * would fail.
 */
export function refuse(file: File, rules: UploadRules, tr: RefusalText): string | undefined {
    if (rules.maxSize !== undefined && file.size > rules.maxSize * 1024) {
        return tr("too_large", { max: humanSize(rules.maxSize) });
    }

    if (rules.minSize !== undefined && file.size < rules.minSize * 1024) {
        return tr("too_small", { min: humanSize(rules.minSize) });
    }

    const accepted = rules.acceptedFileTypes;

    if (accepted && accepted.length > 0 && !matchesType(accepted, file.type)) {
        return tr("wrong_type");
    }

    if (rules.image === true && !file.type.startsWith("image/")) {
        return tr("wrong_type");
    }

    return undefined;
}


/** v5 compares to one hundredth, so a 1920 by 1080 file is 16:9. */
const RATIO_TOLERANCE = 0.01;

export async function mismatchesRatio(file: File, ratios: number[]): Promise<boolean> {
    if (ratios.length === 0 || !file.type.startsWith("image/")) {
        return false;
    }

    const actual = await imageRatio(file);

    return actual !== undefined && !ratios.some((ratio) => Math.abs(actual - ratio) <= RATIO_TOLERANCE);
}
