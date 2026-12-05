mergeInto(LibraryManager.library, {
  PlantboyBridgeRoundTrip: function (targetObjectPtr, callbackMethodPtr, payloadPtr) {
    const targetObject = UTF8ToString(targetObjectPtr);
    const callbackMethod = UTF8ToString(callbackMethodPtr);
    const rawPayload = UTF8ToString(payloadPtr);
    const origin = typeof window === "undefined" ? "unknown" : window.location.origin;

    const deliver = (method, message) => {
      if (typeof SendMessage === "function") {
        SendMessage(targetObject, method, message);
      } else if (globalThis.unityInstance && typeof globalThis.unityInstance.SendMessage === "function") {
        globalThis.unityInstance.SendMessage(targetObject, method, message);
      }
    };

    let request;
    try {
      request = JSON.parse(rawPayload);
    } catch (error) {
      deliver(callbackMethod, JSON.stringify({
        kind: "unity_spike_bridge_error",
        transport: "jslib",
        sameOrigin: true,
        origin,
        receivedAtMs: performance.now(),
        error: String(error)
      }));
      return;
    }

    // The existing TypeScript host may install this function beside the Unity canvas. It owns
    // authority/protocol work; Unity only receives the presentation bridge response.
    const hostAuthority = globalThis.plantboyUnityAuthorityBridge;
    if (typeof hostAuthority === "function") {
      Promise.resolve(hostAuthority(request)).then((response) => {
        if (response && response.snapshot) {
          deliver("OnAuthoritySnapshot", JSON.stringify(response.snapshot));
        }
        deliver(callbackMethod, JSON.stringify({
          kind: "unity_spike_bridge_response",
          transport: "jslib-host",
          sameOrigin: true,
          origin,
          receivedAtMs: performance.now(),
          response
        }));
      }).catch((error) => {
        deliver(callbackMethod, JSON.stringify({
          kind: "unity_spike_bridge_error",
          transport: "jslib-host",
          sameOrigin: true,
          origin,
          receivedAtMs: performance.now(),
          error: String(error)
        }));
      });
      return;
    }

    // Standalone spike fallback: this is still a same-origin JS bridge round trip, but it does
    // not pretend to be the production WebSocket/MessagePack authority.
    deliver(callbackMethod, JSON.stringify({
      kind: request.kind || "unity_spike_bridge_ping",
      transport: "jslib-echo",
      sameOrigin: true,
      origin,
      receivedAtMs: performance.now(),
      payload: request.payload || "presentation-only"
    }));
  }
});
