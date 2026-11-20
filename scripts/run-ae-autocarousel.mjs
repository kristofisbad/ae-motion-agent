import { runAeOwnerActionSuite } from "./run-ae-owner-action.mjs";

await runAeOwnerActionSuite({
  sessionName: "ae-motion-agent-autocarousel",
  actionId: "autocarousel.create",
  selftestFile: "tests/host/AutoCarousel-SelfTest.jsx",
  logFile: ".local/stage-12/autocarousel-last.log",
  copyFfx: true
});
