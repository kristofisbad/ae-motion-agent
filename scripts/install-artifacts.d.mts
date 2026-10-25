export const BUNDLE_ID: string;
export function installPanel(options: {
  source: string;
  userCepRoot: string;
  otherCepRoots?: string[];
  token: string;
  agent?: { claude: string; mcpConfig: string; workdir: string } | null;
}): Promise<string>;
