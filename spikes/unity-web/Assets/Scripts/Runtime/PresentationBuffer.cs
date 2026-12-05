using System;
using System.Collections.Generic;
using UnityEngine;

namespace Plantboy.UnityWebSpike
{
    /// <summary>
    /// Display-time interpolation only. It never advances authority state and never invents
    /// entity transitions. The 20 Hz source pushes samples; Update presents between them.
    /// </summary>
    public sealed class PresentationBuffer
    {
        private readonly Queue<BufferedSnapshot> _snapshots = new();
        private readonly float _delayMs;

        public PresentationBuffer(float delayMs)
        {
            _delayMs = delayMs;
        }

        public int Count => _snapshots.Count;

        public void Push(SnapshotEnvelope snapshot, double receivedAtMs)
        {
            if (snapshot == null || snapshot.entities == null)
            {
                return;
            }

            _snapshots.Enqueue(new BufferedSnapshot(snapshot, receivedAtMs));
            while (_snapshots.Count > 4)
            {
                _snapshots.Dequeue();
            }
        }

        public SnapshotEnvelope Sample(double displayTimeMs)
        {
            if (_snapshots.Count == 0)
            {
                return null;
            }

            var targetTime = displayTimeMs - _delayMs;
            while (_snapshots.Count >= 2)
            {
                var first = _snapshots.Peek();
                var second = Second();
                if (second.ReceivedAtMs > targetTime)
                {
                    break;
                }

                _snapshots.Dequeue();
            }

            if (_snapshots.Count == 1)
            {
                return _snapshots.Peek().Snapshot;
            }

            var a = _snapshots.Peek();
            var b = Second();
            var denominator = Math.Max(0.001, b.ReceivedAtMs - a.ReceivedAtMs);
            var alpha = Mathf.Clamp01((float)((targetTime - a.ReceivedAtMs) / denominator));
            return Interpolate(a.Snapshot, b.Snapshot, alpha);
        }

        private BufferedSnapshot Second()
        {
            using var enumerator = _snapshots.GetEnumerator();
            enumerator.MoveNext();
            enumerator.MoveNext();
            return enumerator.Current;
        }

        private static SnapshotEnvelope Interpolate(SnapshotEnvelope a, SnapshotEnvelope b, float alpha)
        {
            var result = new SnapshotEnvelope
            {
                fixtureId = b.fixtureId,
                protocolMajor = b.protocolMajor,
                protocolMinor = b.protocolMinor,
                snapshotSchemaRevision = b.snapshotSchemaRevision,
                tick = b.tick,
                authorityTimeMs = b.authorityTimeMs,
                contentRevision = b.contentRevision,
                tuningRevision = b.tuningRevision,
                assetVersion = b.assetVersion,
                entities = new SnapshotEntity[b.entities.Length]
            };

            for (var index = 0; index < result.entities.Length; index++)
            {
                var next = b.entities[index];
                var previous = index < a.entities.Length ? a.entities[index] : next;
                result.entities[index] = new SnapshotEntity
                {
                    id = next.id,
                    kind = next.kind,
                    assetId = next.assetId,
                    worldX = Mathf.Lerp(previous.worldX, next.worldX, alpha),
                    worldY = Mathf.Lerp(previous.worldY, next.worldY, alpha),
                    worldZ = Mathf.Lerp(previous.worldZ, next.worldZ, alpha),
                    yaw = Mathf.LerpAngle(previous.yaw, next.yaw, alpha),
                    visible = next.visible
                };
            }

            return result;
        }

        private readonly struct BufferedSnapshot
        {
            public readonly SnapshotEnvelope Snapshot;
            public readonly double ReceivedAtMs;

            public BufferedSnapshot(SnapshotEnvelope snapshot, double receivedAtMs)
            {
                Snapshot = snapshot;
                ReceivedAtMs = receivedAtMs;
            }
        }
    }
}
