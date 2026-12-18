import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { delimiter, dirname } from "node:path";

function emit(payload) {
  process.stdout.write(JSON.stringify(payload));
}

function warn(event, detail) {
  const message = `NPC Context could not run: ${detail}. Continue with focused reads.`;
  emit({
    systemMessage: message,
    hookSpecificOutput: { hookEventName: event, additionalContext: message }
  });
}

const event = process.argv[2];
const npc = process.argv[3];
if (!["SessionStart", "UserPromptSubmit"].includes(event) || !npc) {
  throw new Error("Expected a supported hook event and the NPC Context CLI path.");
}

try {
  const input = JSON.parse(readFileSync(0, "utf8"));
  if (typeof input.cwd !== "string" || !input.cwd) {
    warn(event, "the agent did not provide a working directory");
  } else {
    const options = {
      encoding: "utf8",
      env: { ...process.env, PATH: [dirname(process.execPath), process.env.PATH].filter(Boolean).join(delimiter) },
      killSignal: "SIGKILL",
      maxBuffer: 65536
    };
    const startup = event === "SessionStart";
    const protection = startup
      ? spawnSync(process.execPath, [npc, "protect", "--root", input.cwd], { ...options, timeout: 2500 })
      : undefined;
    const preview = spawnSync(process.execPath, [npc, "preview", "--project-only", "--compact", "--stdin", "--index-ms", "5000", "--root", input.cwd], {
      ...options,
      input: !startup && typeof input.prompt === "string" ? input.prompt.slice(0, 8192) : "",
      timeout: 8000
    });
    if (preview.error?.code === "ETIMEDOUT") {
      warn(event, "the project scan timed out");
    } else if (preview.error?.code === "ENOENT") {
      warn(event, "the global npc-context executable is missing");
    } else if (preview.status !== 0) {
      warn(event, "the preview command failed");
    } else {
      const result = {};
      if (protection && protection.status !== 0) {
        result.systemMessage = "NPC Context could not update local Git protection.";
      }
      const additionalContext = preview.stdout.trim();
      if (additionalContext.startsWith("NPC Context (partial)")) {
        result.systemMessage = "NPC Context returned a partial index. Continue with focused reads.";
      }
      if (additionalContext) {
        result.hookSpecificOutput = { hookEventName: event, additionalContext };
      }
      if (result.systemMessage || result.hookSpecificOutput) emit(result);
    }
  }
} catch {
  warn(event, "the hook could not read its input or generate the project map");
}
