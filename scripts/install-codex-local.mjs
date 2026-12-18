// Compatibility entry point for existing installations.
import { installInstructions } from "../dist/install/adapters.js";

const installed = await installInstructions(process.cwd(), "global", "codex", {
  hooks: true,
  cliPath: process.argv[2]
});
console.log("Installed NPC Context for Codex", ...installed.files);
