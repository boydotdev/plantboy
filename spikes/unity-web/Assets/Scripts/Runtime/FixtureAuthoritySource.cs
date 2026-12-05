using System;

namespace Plantboy.UnityWebSpike
{
    /// <summary>
    /// Deterministic render-only source for PB-ENGINE-COMPARE-1. Replace this object with a
    /// TypeScript read-model adapter; do not move simulation or protocol authority into Unity.
    /// </summary>
    public sealed class FixtureAuthoritySource
    {
        public event Action<SnapshotEnvelope, double> SnapshotProduced;

        private WorkloadTier _tier;
        private double _lastTickAtMs;
        private int _tick;
        private bool _started;

        public FixtureAuthoritySource(WorkloadTier tier)
        {
            _tier = tier;
        }

        public WorkloadTier Tier => _tier;
        public int Tick => _tick;

        public void Start(double nowMs)
        {
            _lastTickAtMs = nowMs - WorkloadFixture.TickMs;
            _started = true;
        }

        public void SetTier(WorkloadTier tier)
        {
            _tier = tier;
            _tick = 0;
            _lastTickAtMs = 0;
        }

        public void Advance(double nowMs)
        {
            if (!_started)
            {
                return;
            }

            var ticksDue = 0;
            while (nowMs - _lastTickAtMs >= WorkloadFixture.TickMs && ticksDue < 4)
            {
                _lastTickAtMs += WorkloadFixture.TickMs;
                _tick++;
                SnapshotProduced?.Invoke(WorkloadFixture.BuildSnapshot(_tier, _tick), _lastTickAtMs);
                ticksDue++;
            }
        }
    }
}
