using UnityEngine;

namespace Plantboy.UnityWebSpike
{
    public sealed class SpikeCameraRig : MonoBehaviour
    {
        private const float MinZoom = 2f;
        private const float MaxZoom = 4f;
        private const float BaseOrthoSize = 11.5f;

        private Camera _camera;
        private Vector3 _focus;
        private float _zoom = 2f;

        public Camera Camera => _camera;
        public int ZoomLevel => Mathf.RoundToInt(_zoom);
        public Vector3 Focus => _focus;

        public bool TryScreenToTile(Vector2 screenPosition, out Vector2Int tile)
        {
            tile = default;
            if (_camera == null)
            {
                return false;
            }

            var ray = _camera.ScreenPointToRay(screenPosition);
            var plane = new Plane(Vector3.up, Vector3.zero);
            if (!plane.Raycast(ray, out var distance))
            {
                return false;
            }

            var world = ray.GetPoint(distance);
            var x = Mathf.RoundToInt(world.x + (WorkloadFixture.GardenWidth - 1) * 0.5f);
            var y = Mathf.RoundToInt(world.z + (WorkloadFixture.GardenHeight - 1) * 0.5f);
            if (x < 0 || x >= WorkloadFixture.GardenWidth || y < 0 || y >= WorkloadFixture.GardenHeight)
            {
                return false;
            }

            tile = new Vector2Int(x, y);
            return true;
        }

        public void Initialize()
        {
            var cameraObject = new GameObject("IsometricCamera");
            cameraObject.transform.SetParent(transform, false);
            _camera = cameraObject.AddComponent<Camera>();
            _camera.orthographic = true;
            _camera.clearFlags = CameraClearFlags.SolidColor;
            _camera.backgroundColor = new Color(0.08f, 0.05f, 0.12f, 1f);
            _camera.nearClipPlane = 0.1f;
            _camera.farClipPlane = 200f;
            _camera.allowHDR = false;
            _camera.depth = -1;
            _focus = Vector3.zero;
            UpdateTransform();
        }

        public void Tick(SpikeInputFrame input, float deltaTime)
        {
            var planarMove = new Vector3(input.move.x, 0f, input.move.y);
            var cameraRelativeMove = Quaternion.Euler(0f, 45f, 0f) * planarMove;
            _focus += cameraRelativeMove * (deltaTime * 8f / _zoom);

            if (input.pointerDelta.sqrMagnitude > 0f && input.pointerDown)
            {
                _focus += new Vector3(-input.pointerDelta.x, 0f, -input.pointerDelta.y) * (0.015f / _zoom);
            }

            if (Mathf.Abs(input.wheel) > 0.001f)
            {
                _zoom = Mathf.Clamp(_zoom + Mathf.Sign(input.wheel), MinZoom, MaxZoom);
            }

            if (Mathf.Abs(input.pinchDelta) > 0.001f)
            {
                _zoom = Mathf.Clamp(_zoom + Mathf.Sign(input.pinchDelta), MinZoom, MaxZoom);
            }

            UpdateTransform();
        }

        private void UpdateTransform()
        {
            if (_camera == null)
            {
                return;
            }

            _camera.orthographicSize = BaseOrthoSize / _zoom;
            _camera.transform.position = _focus + new Vector3(11f, 13f, -11f);
            _camera.transform.rotation = Quaternion.Euler(48f, 45f, 0f);
        }
    }
}
