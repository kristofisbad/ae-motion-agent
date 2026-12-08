export { AeBridgeClient, type ClientOptions } from "./bridge-client";
export { startBridge, type BridgeHandle, type BridgeOptions } from "./bridge-server";
export { AE_NOT_CONNECTED_HINT, MISMATCH_HINT, MotionAgentError } from "./errors";
export { cancellable } from "./cancel";
export { callHost, hostScript, type CepHost } from "./host-call";
export { validatePlan } from "./plan-validator";
export { resolvedPlanProblem } from "./plan-effects";
export {
  SETTINGS_ENV,
  applyExpressionsArg,
  expressionsEnabled,
  setExpressionsOverride,
  settingsFile
} from "./settings";
export {
  CYCLE_PARAM,
  generatedPresetFolder,
  nodePresetIo,
  patchColoramaPreset,
  readColoramaCycle,
  writeGeneratedPresets,
  type PresetIo
} from "./colorama-preset";
export { compilePlan, type CompiledPlan } from "./plan-compiler";
export { expandPlan, type PlanExpansion } from "./plan-expander";
export { explainComp } from "./explain";
export { buildScene, fitText, installedFonts, sceneSummary, type SceneBuild } from "./build-scene";
export {
  compileScene,
  estimateTextBox,
  safeArea,
  STYLES,
  DEFAULT_SAFE_MARGIN,
  type CompiledScene,
  type SceneTextFit,
  type SafeArea,
  type StyleDefinition
} from "./scene";
export { checkFrames, checkTargets, opacityKeys, sampleFrames, structuralWarnings } from "./checks";
export {
  IDENTITY_AFFINE,
  applyAffine,
  centerAnchorDelta,
  chainMatrix2D,
  invertAffine,
  localMatrix2D,
  measureWorld2D,
  multiplyAffine,
  type Affine2D,
  type Rect2D,
  type Transform2D,
  type WorldMeasure
} from "./geometry";
export {
  collectRenders,
  planFrames,
  readReference,
  renderFolder,
  sweepStaleRenders,
  RENDER_FOLDER,
  type RenderedFrame
} from "./render";
export {
  capturePlanContext,
  chunks,
  captureProjectContext,
  applyPlan,
  type PlanHost,
  type ApplyPlanOptions
} from "./plan-executor";
export {
  AUDIT_RETENTION,
  createAuditLog,
  pruneAuditLogs,
  type AuditEntry,
  type AuditLog,
  type AuditRetention,
  type AuditSink
} from "./audit-log";
export {
  groupFonts,
  searchFonts,
  type FontFamily,
  type FontSearch,
  type InstalledFont
} from "./fonts";
export {
  approvedPackCalls,
  approvedPackOwnerActions,
  fingerprintFiles,
  loadPack,
  motionDockActionNames,
  packsRoot,
  readApprovals,
  scanPacks,
  writeApprovals,
  type LoadedPack,
  type PackApproval,
  type PackListing,
  type PackScan,
  type PackStatus
} from "./action-pack-store";
