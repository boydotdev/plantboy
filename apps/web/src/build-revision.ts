import { CONTENT_REVISION, TUNING_REVISION } from "@plantboy/content";
import { PROTOCOL_MAJOR, PROTOCOL_MINOR } from "@plantboy/contracts";

declare const __PLANTBOY_BUILD_COMMIT__: string;
declare const __PLANTBOY_ASSET_VERSION__: string;

/**
 * This is substituted by Vite from the same release inputs used to write the server's
 * .plantboy-deploy-commit file. A room handshake therefore cannot be downgraded by fetching a
 * mutable /version.json after the application bundle has loaded.
 */
export const BUNDLED_RUNTIME_VERSION = {
  commit: __PLANTBOY_BUILD_COMMIT__,
  protocolMajor: PROTOCOL_MAJOR,
  protocolMinor: PROTOCOL_MINOR,
  contentRevision: CONTENT_REVISION,
  tuningRevision: TUNING_REVISION,
  assetVersion: __PLANTBOY_ASSET_VERSION__
} as const;
