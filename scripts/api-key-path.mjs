// The panel's Anthropic API key lives outside the repository, readable only by
// the WSL user (Stage 11-1).
import { homedir } from "node:os";
import { join } from "node:path";

export const API_KEY_FILE = join(homedir(), ".config/ae-motion-agent/anthropic-api-key");
export const API_SESSIONS_DIR = join(homedir(), ".cache/ae-motion-agent/agent/api-sessions");
