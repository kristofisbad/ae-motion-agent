import type { OwnerActionBundle } from "@ae-motion-agent/contracts";

export function loadOwnerActionBundles(
  root: string,
  bundles: readonly OwnerActionBundle[],
  options?: { sync?: boolean }
): Promise<string>;
