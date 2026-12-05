/**
 * Non-production host sketch. The real Plantboy shell remains the authority and can install
 * this function beside a Unity canvas without changing contracts or moving the reducer.
 * Keep the function outside the production client until the adapter comparison gates pass.
 */
export type UnityBridgeRequest = {
  kind: string;
  fixtureId?: string;
  protocolMajor?: number;
  protocolMinor?: number;
  snapshotSchemaRevision?: number;
  payload?: string;
  sentAtMs?: number;
};

export type UnityBridgeResponse = {
  kind: "unity_spike_bridge_response";
  transport: "jslib-host";
  sameOrigin: true;
  origin: string;
  receivedAtMs: number;
  response: {
    protocolMajor: number;
    protocolMinor: number;
    snapshotSchemaRevision: number;
    accepted: boolean;
    snapshot?: unknown;
  };
};

export function installUnityAuthorityBridge(
  readModelRevision: () => { protocolMajor: number; protocolMinor: number; snapshotSchemaRevision: number }
): void {
  window.plantboyUnityAuthorityBridge = async (request: UnityBridgeRequest): Promise<UnityBridgeResponse["response"]> => {
    const revision = readModelRevision();
    return {
      ...revision,
      accepted:
        request.protocolMajor === revision.protocolMajor &&
        request.protocolMinor === revision.protocolMinor &&
        request.snapshotSchemaRevision === revision.snapshotSchemaRevision
    };
  };
}

declare global {
  interface Window {
    plantboyUnityAuthorityBridge?: (request: UnityBridgeRequest) => Promise<unknown> | unknown;
  }
}
