using System;
using System.Runtime.InteropServices;
using UnityEngine;

namespace Plantboy.UnityWebSpike
{
    /// <summary>
    /// One narrow same-origin JavaScript bridge seam. In a real comparison host, the TypeScript
    /// authority installs window.plantboyUnityAuthorityBridge and supplies read-model snapshots.
    /// Unity never owns the reducer, protocol codec, persistence, or network authority.
    /// </summary>
    public sealed class PlantboyAuthorityBridge : MonoBehaviour
    {
        public event Action<string> ResponseReceived;
        public event Action<SnapshotEnvelope> SnapshotReceived;
        public string LastResponse { get; private set; } = "not-started";

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")]
        private static extern void PlantboyBridgeRoundTrip(string targetObject, string callbackMethod, string payload);
#endif

        public void SendInputAction(SpikeInputAction action)
        {
            if (action == null)
            {
                return;
            }

            SendJson(JsonUtility.ToJson(action));
        }

        public void SendRoundTripPing()
        {
            var request = new BridgeRoundTripEnvelope
            {
                sentAtMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
            };
            SendJson(JsonUtility.ToJson(request));
        }

        public void OnBridgeResponse(string payload)
        {
            LastResponse = payload ?? string.Empty;
            ResponseReceived?.Invoke(LastResponse);
        }

        /// <summary>
        /// Host callback for a presentation snapshot produced by the existing TypeScript store.
        /// Canonical checksum and revision validation remains on the TypeScript side.
        /// </summary>
        public void OnAuthoritySnapshot(string payload)
        {
            if (string.IsNullOrWhiteSpace(payload))
            {
                return;
            }

            var snapshot = JsonUtility.FromJson<SnapshotEnvelope>(payload);
            if (snapshot != null)
            {
                SnapshotReceived?.Invoke(snapshot);
            }
        }

        private void SendJson(string payload)
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            PlantboyBridgeRoundTrip(gameObject.name, nameof(OnBridgeResponse), payload);
#else
            // Editor and source-only fallback keep the project openable without a WebGL player.
            OnBridgeResponse(JsonUtility.ToJson(new BridgeRoundTripResponse
            {
                kind = "unity_spike_bridge_ping",
                transport = "editor-fallback",
                sameOrigin = false,
                origin = "editor",
                receivedAtMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
            }));
#endif
        }
    }
}
