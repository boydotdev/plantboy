using System;
using System.Collections;
using System.Threading.Tasks;
using UnityEngine;

namespace Plantboy.UnityWebSpike
{
    public sealed class PlantboySpikeBootstrap : MonoBehaviour
    {
        [SerializeField] private WorkloadTier initialTier = WorkloadTier.L40;
        [SerializeField] private float presentationDelayMs = 33f;

        private FixtureAuthoritySource _fixtureAuthority;
        private PresentationBuffer _presentationBuffer;
        private ProofAssetCatalog _assetCatalog;
        private SpikeRenderer _renderer;
        private SpikeCameraRig _cameraRig;
        private SpikeInputRouter _inputRouter;
        private PlantboyAuthorityBridge _bridge;
        private SnapshotEnvelope _latestSample;
        private bool _ready;
        private bool _rebuilding;
        private bool _externalAuthorityActive;
        private string _bridgeStatus = "waiting for bridge";

        private async void Start()
        {
            Application.targetFrameRate = 0;
            QualitySettings.vSyncCount = 1;
            Time.fixedDeltaTime = WorkloadFixture.TickMs / 1000f;
            Physics.autoSimulation = false;

            _cameraRig = gameObject.AddComponent<SpikeCameraRig>();
            _cameraRig.Initialize();
            _inputRouter = gameObject.AddComponent<SpikeInputRouter>();
            _inputRouter.ActionProduced += OnActionProduced;
            _bridge = gameObject.AddComponent<PlantboyAuthorityBridge>();
            _bridge.ResponseReceived += OnBridgeResponse;
            _bridge.SnapshotReceived += OnExternalSnapshot;
            _renderer = gameObject.AddComponent<SpikeRenderer>();
            _presentationBuffer = new PresentationBuffer(presentationDelayMs);
            _fixtureAuthority = new FixtureAuthoritySource(initialTier);
            _fixtureAuthority.SnapshotProduced += OnFixtureSnapshot;

            CreateLighting();
            _assetCatalog = new ProofAssetCatalog();
            try
            {
                await _assetCatalog.LoadAllAsync();
                await _renderer.InitializeAsync(_assetCatalog, initialTier);
                _fixtureAuthority.Start(Time.realtimeSinceStartupAsDouble * 1000d);
                _bridge.SendRoundTripPing();
                _ready = true;
            }
            catch (Exception error)
            {
                _bridgeStatus = $"asset load failed: {error.Message}";
                Debug.LogException(error);
            }
        }

        private void Update()
        {
            if (!_ready)
            {
                return;
            }

            var nowMs = Time.realtimeSinceStartupAsDouble * 1000d;
            if (!_externalAuthorityActive)
            {
                _fixtureAuthority.Advance(nowMs);
            }
            _cameraRig.Tick(_inputRouter.Current, Time.unscaledDeltaTime);
            _latestSample = _presentationBuffer.Sample(nowMs);
            _renderer.Present(_latestSample);

            if (_inputRouter.Current.tier40Down)
            {
                RequestTier(WorkloadTier.L40);
            }
            else if (_inputRouter.Current.tier100Down)
            {
                RequestTier(WorkloadTier.L100);
            }
        }

        private void OnDestroy()
        {
            if (_inputRouter != null)
            {
                _inputRouter.ActionProduced -= OnActionProduced;
            }
            if (_fixtureAuthority != null)
            {
                _fixtureAuthority.SnapshotProduced -= OnFixtureSnapshot;
            }
            if (_bridge != null)
            {
                _bridge.SnapshotReceived -= OnExternalSnapshot;
            }
            if (_assetCatalog != null)
            {
                _assetCatalog.Dispose();
            }
        }

        private void OnFixtureSnapshot(SnapshotEnvelope snapshot, double receivedAtMs)
        {
            _presentationBuffer.Push(snapshot, receivedAtMs);
        }

        private void OnActionProduced(SpikeInputAction action)
        {
            // Camera movement stays local to the presentation layer. Contextual/select/emote
            // actions are forwarded to the existing authority seam as normalized data.
            if (action.kind == SpikeInputKind.Select || action.kind == SpikeInputKind.Hover)
            {
                action.hasTile = _cameraRig.TryScreenToTile(new Vector2(action.screenX, action.screenY), out var tile);
                if (action.hasTile)
                {
                    action.tileX = tile.x;
                    action.tileY = tile.y;
                }
            }
            _bridge.SendInputAction(action);
        }

        private void OnBridgeResponse(string payload)
        {
            _bridgeStatus = payload;
        }

        private void OnExternalSnapshot(SnapshotEnvelope snapshot)
        {
            _externalAuthorityActive = true;
            _presentationBuffer.Push(snapshot, Time.realtimeSinceStartupAsDouble * 1000d);
            _bridgeStatus = "host snapshot accepted";
        }

        private void RequestTier(WorkloadTier tier)
        {
            if (_rebuilding || _fixtureAuthority.Tier == tier)
            {
                return;
            }

            StartCoroutine(RebuildTier(tier));
        }

        private IEnumerator RebuildTier(WorkloadTier tier)
        {
            _rebuilding = true;
            _fixtureAuthority.SetTier(tier);
            var task = _renderer.RebuildDynamicAsync(tier);
            while (!task.IsCompleted)
            {
                yield return null;
            }

            if (task.IsFaulted)
            {
                Debug.LogException(task.Exception);
            }
            _rebuilding = false;
        }

        private static void CreateLighting()
        {
            var lightObject = new GameObject("PresentationLight");
            var light = lightObject.AddComponent<Light>();
            light.type = LightType.Directional;
            light.intensity = 1.2f;
            light.color = new Color(1f, 0.82f, 0.68f, 1f);
            light.transform.rotation = Quaternion.Euler(38f, -35f, 0f);
        }

        private void OnGUI()
        {
            var tier = _fixtureAuthority == null ? initialTier : _fixtureAuthority.Tier;
            var tick = _fixtureAuthority == null ? 0 : _fixtureAuthority.Tick;
            GUI.Box(new Rect(14f, 14f, 390f, 145f), string.Empty);
            GUI.Label(new Rect(28f, 24f, 360f, 22f), "PLANTBOY · UNITY WEB SPIKE");
            GUI.Label(new Rect(28f, 48f, 360f, 22f), $"PB-ENGINE-COMPARE-1 · {tier} · {WorkloadFixture.ExpectedEntityCount(tier)} entities");
            GUI.Label(new Rect(28f, 72f, 360f, 22f), $"Garden {WorkloadFixture.WalkableTileCount} tiles · tick {tick} · buffer {_presentationBuffer?.Count ?? 0}");
            GUI.Label(new Rect(28f, 96f, 360f, 22f), "WASD/arrows move · drag pan · wheel/pinch zoom · 1/2 tiers");
            GUI.Label(new Rect(28f, 120f, 360f, 22f), $"Bridge: {_bridgeStatus}");
        }
    }
}
