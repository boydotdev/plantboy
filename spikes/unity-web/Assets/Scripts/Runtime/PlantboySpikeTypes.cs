using System;
using System.Collections.Generic;
using UnityEngine;

namespace Plantboy.UnityWebSpike
{
    public enum WorkloadTier
    {
        L40 = 40,
        L100 = 100
    }

    public enum SpikeEntityKind
    {
        Actor,
        Plant,
        Device,
        Hazard,
        Pickup,
        Vfx,
        Indicator
    }

    public enum SpikeInputKind
    {
        Move,
        Contextual,
        Select,
        CameraZoom,
        Emote,
        ContextualHold,
        Hover
    }

    [Serializable]
    public sealed class SnapshotEntity
    {
        public int id;
        public SpikeEntityKind kind;
        public string assetId = string.Empty;
        public float worldX;
        public float worldY;
        public float worldZ;
        public float yaw;
        public bool visible = true;
    }

    [Serializable]
    public sealed class SnapshotEnvelope
    {
        public string fixtureId = WorkloadFixture.FixtureId;
        public int protocolMajor = 1;
        public int protocolMinor = 5;
        public int snapshotSchemaRevision = 5;
        public int tick;
        public long authorityTimeMs;
        public string contentRevision = "content-53b812184dcbb1ae820374cf";
        public string tuningRevision = "tuning-92d99687aee84360ef4e0894";
        public string assetVersion = "0.1.0";
        public SnapshotEntity[] entities = Array.Empty<SnapshotEntity>();
    }

    [Serializable]
    public sealed class BridgeRoundTripEnvelope
    {
        public string kind = "unity_spike_bridge_ping";
        public string fixtureId = WorkloadFixture.FixtureId;
        public int protocolMajor = 1;
        public int protocolMinor = 5;
        public int snapshotSchemaRevision = 5;
        public string payload = "presentation-only";
        public long sentAtMs;
    }

    [Serializable]
    public sealed class BridgeRoundTripResponse
    {
        public string kind = string.Empty;
        public string transport = string.Empty;
        public bool sameOrigin;
        public string origin = string.Empty;
        public long receivedAtMs;
        public string error = string.Empty;
    }

    [Serializable]
    public sealed class SpikeInputAction
    {
        public SpikeInputKind kind;
        public float x;
        public float y;
        public float value;
        public float screenX;
        public float screenY;
        public int tileX;
        public int tileY;
        public bool hasTile;
        public long clientTimeMs;
    }

    [Serializable]
    public struct SpikeInputFrame
    {
        public Vector2 move;
        public Vector2 pointerDelta;
        public Vector2 pointerPosition;
        public float wheel;
        public float pinchDelta;
        public bool pointerDown;
        public bool contextualDown;
        public bool contextualHold;
        public bool emoteDown;
        public bool tier40Down;
        public bool tier100Down;
    }

    public static class WorkloadFixture
    {
        public const string FixtureId = "PB-ENGINE-COMPARE-1";
        public const string Seed = "engine-migration-scope-v1";
        public const int TickRateHz = 20;
        public const int TickMs = 50;
        public const int GardenWidth = 10;
        public const int GardenHeight = 14;
        public const int WalkableTileCount = GardenWidth * GardenHeight;

        private readonly struct EntitySpec
        {
            public readonly SpikeEntityKind Kind;
            public readonly string AssetId;
            public readonly int Count;

            public EntitySpec(SpikeEntityKind kind, string assetId, int count)
            {
                Kind = kind;
                AssetId = assetId;
                Count = count;
            }
        }

        public static SnapshotEnvelope BuildSnapshot(WorkloadTier tier, int tick)
        {
            var entities = new List<SnapshotEntity>((int)tier);
            var id = 0;
            foreach (var spec in Specs(tier))
            {
                for (var index = 0; index < spec.Count; index++)
                {
                    var tileIndex = (id * 17 + index * 3 + 9) % WalkableTileCount;
                    var tileX = tileIndex % GardenWidth;
                    var tileY = tileIndex / GardenWidth;
                    var drift = Mathf.Sin((tick + id * 7) * 0.09f) * 0.08f;
                    var world = TileToWorld(tileX, tileY) + new Vector3(drift, 0f, drift * 0.5f);
                    entities.Add(new SnapshotEntity
                    {
                        id = id,
                        kind = spec.Kind,
                        assetId = spec.AssetId,
                        worldX = world.x,
                        worldY = world.y,
                        worldZ = world.z,
                        yaw = (id % 4) * 90f,
                        visible = true
                    });
                    id++;
                }
            }

            return new SnapshotEnvelope
            {
                tick = tick,
                authorityTimeMs = (long)tick * TickMs,
                entities = entities.ToArray()
            };
        }

        public static Vector3 TileToWorld(int tileX, int tileY)
        {
            var x = tileX - (GardenWidth - 1) * 0.5f;
            var z = tileY - (GardenHeight - 1) * 0.5f;
            return new Vector3(x, 0f, z);
        }

        public static int ExpectedEntityCount(WorkloadTier tier)
        {
            var total = 0;
            foreach (var spec in Specs(tier))
            {
                total += spec.Count;
            }
            return total;
        }

        public static IReadOnlyDictionary<SpikeEntityKind, int> Composition(WorkloadTier tier)
        {
            var result = new Dictionary<SpikeEntityKind, int>();
            foreach (var spec in Specs(tier))
            {
                result[spec.Kind] = spec.Count;
            }
            return result;
        }

        private static IReadOnlyList<EntitySpec> Specs(WorkloadTier tier)
        {
            if (tier == WorkloadTier.L100)
            {
                return new[]
                {
                    new EntitySpec(SpikeEntityKind.Actor, "char_plantboy", 4),
                    new EntitySpec(SpikeEntityKind.Plant, "plant_sproutling_s4", 60),
                    new EntitySpec(SpikeEntityKind.Device, "dev_well", 16),
                    new EntitySpec(SpikeEntityKind.Hazard, "plant_sproutling_husk", 8),
                    new EntitySpec(SpikeEntityKind.Pickup, "plant_sproutling_s1", 4),
                    new EntitySpec(SpikeEntityKind.Vfx, "plant_sproutling_wilt", 4),
                    new EntitySpec(SpikeEntityKind.Indicator, "plant_sproutling_s4", 4)
                };
            }

            return new[]
            {
                new EntitySpec(SpikeEntityKind.Actor, "char_plantboy", 2),
                new EntitySpec(SpikeEntityKind.Plant, "plant_sproutling_s1", 25),
                new EntitySpec(SpikeEntityKind.Device, "dev_well", 6),
                new EntitySpec(SpikeEntityKind.Hazard, "plant_sproutling_husk", 3),
                new EntitySpec(SpikeEntityKind.Pickup, "plant_sproutling_s1", 2),
                new EntitySpec(SpikeEntityKind.Vfx, "plant_sproutling_wilt", 1),
                new EntitySpec(SpikeEntityKind.Indicator, "plant_sproutling_s4", 1)
            };
        }
    }
}
