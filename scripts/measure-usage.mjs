// Stage 10 measurement: MCP tool-definition sizes and the panel's real token
// use from Claude Code session files. Read-only; no After Effects needed.
//   npm run usage:measure [-- --sessions <n>]
import { build } from "esbuild";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "..");
const count = Number(process.argv[process.argv.indexOf("--sessions") + 1]) || 10;

async function toolSizes() {
  const directory = await mkdtemp(join(tmpdir(), "ae-motion-measure-"));
  try {
    const outfile = join(directory, "server.mjs");
    await build({
      entryPoints: [resolve(root, "apps/mcp-server/src/server.ts")],
      bundle: true,
      platform: "node",
      target: "node22",
      format: "esm",
      outfile,
      logLevel: "error",
      loader: { ".md": "text" },
      banner: {
        js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);"
      }
    });
    const { TOOLS, SERVER_INSTRUCTIONS } = await import(pathToFileURL(outfile).href);
    const rows = TOOLS.map((tool) => [tool.name, JSON.stringify(tool).length]);
    const total = rows.reduce((sum, [, size]) => sum + size, 0);
    return { rows, total, instructions: SERVER_INSTRUCTIONS.length };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

// Claude Code names a project folder after its path; the panel's working
// directory is ~/.cache/ae-motion-agent/agent.
async function panelSessions() {
  const folder = join(
    homedir(),
    ".claude/projects/-" +
      join(homedir(), ".cache/ae-motion-agent/agent").slice(1).replace(/[/.]/g, "-")
  );
  let files;
  try {
    files = (await readdir(folder)).filter((name) => name.endsWith(".jsonl"));
  } catch {
    return { folder, sessions: [] };
  }
  const dated = await Promise.all(
    files.map(async (name) => ({ name, time: (await stat(join(folder, name))).mtimeMs }))
  );
  dated.sort((a, b) => b.time - a.time);
  const sessions = [];
  for (const { name, time } of dated.slice(0, count)) {
    const seen = new Set();
    let requests = 0,
      first = null,
      context = 0,
      output = 0,
      model = null;
    for (const line of (await readFile(join(folder, name), "utf8")).split("\n")) {
      if (!line) continue;
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }
      const message = entry.message;
      if (!message?.usage || message.model === "<synthetic>" || seen.has(message.id)) continue;
      seen.add(message.id);
      const usage = message.usage;
      const input =
        (usage.input_tokens ?? 0) +
        (usage.cache_read_input_tokens ?? 0) +
        (usage.cache_creation_input_tokens ?? 0);
      requests++;
      first ??= input;
      context += input;
      output += usage.output_tokens ?? 0;
      model ??= message.model ?? null;
    }
    if (requests > 0)
      sessions.push({
        session: name.slice(0, 8),
        date: new Date(time).toISOString().slice(0, 16),
        model,
        requests,
        firstRequest: first,
        avgContext: Math.round(context / requests),
        totalInput: context,
        output
      });
  }
  return { folder, sessions };
}

const tools = await toolSizes();
console.log("MCP tool definitions (characters):");
for (const [name, size] of tools.rows)
  console.log("  " + name.padEnd(20) + String(size).padStart(7));
console.log("  " + "total".padEnd(20) + String(tools.total).padStart(7));
console.log("  " + "server instructions".padEnd(20) + String(tools.instructions).padStart(7));
const { sessions } = await panelSessions();
console.log("\nPanel sessions (tokens, newest first):");
if (sessions.length === 0) console.log("  none found");
else console.table(sessions);
