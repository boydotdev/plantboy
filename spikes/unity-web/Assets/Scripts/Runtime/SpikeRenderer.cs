using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine;

namespace Plantboy.UnityWebSpike
{
    public sealed class SpikeRenderer : MonoBehaviour
    {
        private readonly Dictionary<int, Transform> _dynamicInstances = new();
        private Transform _gardenRoot;
        private Transform _dynamicRoot;
        private ProofAssetCatalog _catalog;
        private WorkloadTier _tier;
        private bool _gardenReady;

        public int StaticTileCount { get; private set; }
        public int DynamicInstanceCount => _dynamicInstances.Count;

        public async Task InitializeAsync(ProofAssetCatalog catalog, WorkloadTier tier)
        {
            _catalog = catalog;
            _tier = tier;
            _gardenRoot = new GameObject("Garden_140_WalkableTiles").transform;
            _gardenRoot.SetParent(transform, false);
            _dynamicRoot = new GameObject("DynamicEntities").transform;
            _dynamicRoot.SetParent(transform, false);

            await BuildGardenAsync();
            await RebuildDynamicAsync(tier);
            _gardenReady = true;
        }

        public async Task RebuildDynamicAsync(WorkloadTier tier)
        {
            _tier = tier;
            foreach (var instance in _dynamicInstances.Values)
            {
                if (instance != null)
                {
                    Destroy(instance.gameObject);
                }
            }
            _dynamicInstances.Clear();

            var initial = WorkloadFixture.BuildSnapshot(tier, 0);
            foreach (var entity in initial.entities)
            {
                var wrapper = new GameObject($"Entity_{entity.id:D3}_{entity.kind}").transform;
                wrapper.SetParent(_dynamicRoot, false);
                await _catalog.InstantiateAsync(entity.assetId, wrapper, $"Proof_{entity.assetId}");
                _dynamicInstances[entity.id] = wrapper;
                ApplyEntity(wrapper, entity);
            }
        }

        public void Present(SnapshotEnvelope snapshot)
        {
            if (!_gardenReady || snapshot == null || snapshot.entities == null)
            {
                return;
            }

            foreach (var entity in snapshot.entities)
            {
                if (_dynamicInstances.TryGetValue(entity.id, out var instance))
                {
                    ApplyEntity(instance, entity);
                }
            }
        }

        private async Task BuildGardenAsync()
        {
            StaticTileCount = 0;
            for (var y = 0; y < WorkloadFixture.GardenHeight; y++)
            {
                for (var x = 0; x < WorkloadFixture.GardenWidth; x++)
                {
                    var tileRoot = new GameObject($"Tile_{x:D2}_{y:D2}").transform;
                    tileRoot.SetParent(_gardenRoot, false);
                    tileRoot.localPosition = WorkloadFixture.TileToWorld(x, y);
                    var asset = (x + y * WorkloadFixture.GardenWidth) % 7 == 0
                        ? "tile_uni_tilled_dry"
                        : "tile_meadow_ground_1";
                    await _catalog.InstantiateAsync(asset, tileRoot, $"Proof_{asset}");
                    StaticTileCount++;
                }
            }
        }

        private static void ApplyEntity(Transform instance, SnapshotEntity entity)
        {
            instance.localPosition = new Vector3(entity.worldX, entity.worldY, entity.worldZ);
            instance.localRotation = Quaternion.Euler(0f, entity.yaw, 0f);
            instance.gameObject.SetActive(entity.visible);
        }
    }
}
