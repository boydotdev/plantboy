/**
 * Browser-safe persistence surface.  The Node SQLite adapter deliberately lives at the explicit
 * `@plantboy/persistence/sqlite` subpath so a client bundle can never pull in node:sqlite.
 */

export {
  BrowserProfileStore,
  createDefaultProfileDocument,
  PROFILE_STORAGE_KEY,
  rememberRoomResume,
  roomResumeFor
} from "./profile.js";
export type {
  AlmanacDocument,
  ProfileDocument,
  ProfileSettingsDocument,
  ProfileStore,
  RoomResumeDocument
} from "./profile.js";
export {
  IndexedDbSoloCheckpointStore,
  SOLO_CHECKPOINT_DB,
  SOLO_CHECKPOINT_EXPIRY_MS
} from "./indexeddb.js";
export type { SoloCheckpointDocument, SoloCheckpointPayload } from "./indexeddb.js";
export { PageLifecycleController } from "./lifecycle.js";
export type { PageLifecycleState, PageLifecycleListener } from "./lifecycle.js";
export type { SnapshotStore } from "./store.js";
