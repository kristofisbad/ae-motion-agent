import type { EffectCatalog } from "@ae-motion-agent/contracts/effects";

export const BUILT_IN_CATEGORIES: string[];
export const EXCLUDED_MATCH_NAMES: string[];
export function buildEffectCatalog(lines: Record<string, unknown>[]): EffectCatalog;
export function effectMatchNames(catalog: EffectCatalog): string[];
