/**
 * Stable programmatic surface for this plugin. UI and commands should depend
 * on these modules rather than reaching into incidental file internals.
 * This is not a promise of npm package SemVer; it documents the in-repo surface.
 */
export { WikiJsClient, WikiHttpError, explainWikiError, isSystemApiKey } from "./api/wiki-client";
export { PLUGIN_API_ROUTES, matchPluginRoute } from "./api/contract";
export { retryOnTransientError, isTransientError } from "./api/retry";
export { parseDocumentManifest, stringifyDocumentManifest, createEmptyManifest } from "./documents/manifest";
export { resolveSyncTargets } from "./sync/resolve-targets";
export { decideSync } from "./sync/planner";
export { applyClaimDecision } from "./sync/claim";
export { buildDiagnosticExport, redactSecrets, renderDiagnosticMarkdown } from "./plugin/diagnostics";
export { transformMarkdown } from "./content/markdown";