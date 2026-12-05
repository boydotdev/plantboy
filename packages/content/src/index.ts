export * from "./canonical.js";
export * from "./catalog.js";
export * from "./lore.js";
export * from "./tuning.js";

// Kept as source-compatible aliases for the foundation seam. They now point at the complete,
// validated MVP catalog rather than an unbound placeholder revision.
export { CONTENT_REVISION as FOUNDATION_CONTENT_REVISION, TUNING_REVISION as FOUNDATION_TUNING_REVISION } from "./catalog.js";
