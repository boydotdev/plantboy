using System;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
using GLTFast;
using UnityEngine;

namespace Plantboy.UnityWebSpike
{
    /// <summary>
    /// Loads the exact neutral GLBs from StreamingAssets with glTFast. The assets remain
    /// engine-neutral in art/3d; this catalog is the only Unity-specific import seam.
    /// </summary>
    public sealed class ProofAssetCatalog : IDisposable
    {
        private static readonly IReadOnlyDictionary<string, string> AssetFiles = new Dictionary<string, string>
        {
            ["char_plantboy"] = "char_plantboy_lod0.glb",
            ["dev_well"] = "dev_well_lod0.glb",
            ["plant_sproutling_husk"] = "plant_sproutling_husk_lod0.glb",
            ["plant_sproutling_s1"] = "plant_sproutling_s1_lod0.glb",
            ["plant_sproutling_s4"] = "plant_sproutling_s4_lod0.glb",
            ["plant_sproutling_wilt"] = "plant_sproutling_wilt_lod0.glb",
            ["tile_meadow_ground_1"] = "tile_meadow_ground_1_lod0.glb",
            ["tile_uni_tilled_dry"] = "tile_uni_tilled_dry_lod0.glb"
        };

        private readonly Dictionary<string, GltfImport> _imports = new();
        private bool _disposed;

        public IReadOnlyCollection<string> AssetIds => _imports.Keys;

        public async Task LoadAllAsync()
        {
            foreach (var pair in AssetFiles)
            {
                var import = new GltfImport();
                var success = await import.Load(StreamingAssetUri(pair.Value));
                if (!success)
                {
                    import.Dispose();
                    throw new InvalidOperationException($"Could not load proof GLB '{pair.Key}' from {pair.Value}");
                }

                _imports[pair.Key] = import;
            }
        }

        public async Task<GameObject> InstantiateAsync(string assetId, Transform parent, string instanceName)
        {
            var instance = new GameObject(instanceName);
            instance.transform.SetParent(parent, false);

            if (!_imports.TryGetValue(assetId, out var import))
            {
                return CreateFallback(assetId, instance.transform);
            }

            var success = await import.InstantiateMainSceneAsync(instance.transform);
            if (!success)
            {
                Debug.LogWarning($"Proof GLB instantiated with errors: {assetId}");
            }

            return instance;
        }

        public void Dispose()
        {
            if (_disposed)
            {
                return;
            }

            foreach (var import in _imports.Values)
            {
                import.Dispose();
            }

            _imports.Clear();
            _disposed = true;
        }

        private static string StreamingAssetUri(string fileName)
        {
            var path = Path.Combine(Application.streamingAssetsPath, "Proof", fileName).Replace('\\', '/');
            if (Application.platform == RuntimePlatform.WebGLPlayer)
            {
                return path;
            }

            return path.StartsWith("file://", StringComparison.OrdinalIgnoreCase) ? path : $"file://{path}";
        }

        private static GameObject CreateFallback(string assetId, Transform parent)
        {
            var fallback = GameObject.CreatePrimitive(PrimitiveType.Cube);
            fallback.name = $"Fallback_{assetId}";
            fallback.transform.SetParent(parent, false);
            fallback.transform.localScale = new Vector3(0.65f, 0.35f, 0.65f);
            var collider = fallback.GetComponent<Collider>();
            if (collider != null)
            {
                UnityEngine.Object.Destroy(collider);
            }

            var renderer = fallback.GetComponent<Renderer>();
            if (renderer != null)
            {
                renderer.sharedMaterial = new Material(Shader.Find("Standard"))
                {
                    color = new Color(0.9f, 0.12f, 0.35f, 1f)
                };
            }

            return fallback;
        }
    }
}
