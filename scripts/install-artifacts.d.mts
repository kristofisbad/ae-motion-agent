export const BUNDLE_ID: string;
export function installPanel(options: {
  source: string;
  userCepRoot: string;
  otherCepRoots?: string[];
  token: string;
}): Promise<string>;
