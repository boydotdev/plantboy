using System;
using UnityEngine;

namespace Plantboy.UnityWebSpike
{
    public sealed class SpikeInputRouter : MonoBehaviour
    {
        public event Action<SpikeInputAction> ActionProduced;

        public SpikeInputFrame Current { get; private set; }

        private Vector2 _lastPointerPosition;
        private float _lastPinchDistance;
        private float _pointerHoldStartedAt = -1f;
        private float _touchHoldStartedAt = -1f;
        private bool _pointerHoldEmitted;
        private bool _touchHoldEmitted;

        private void Update()
        {
            var pointerPosition = (Vector2)Input.mousePosition;
            var pointerDelta = pointerPosition - _lastPointerPosition;
            _lastPointerPosition = pointerPosition;

            var frame = new SpikeInputFrame
            {
                move = new Vector2(Input.GetAxisRaw("Horizontal"), Input.GetAxisRaw("Vertical")),
                pointerDelta = pointerDelta,
                pointerPosition = pointerPosition,
                wheel = Input.mouseScrollDelta.y,
                pointerDown = Input.GetMouseButton(0),
                contextualDown = Input.GetKeyDown(KeyCode.Space) || Input.GetMouseButtonDown(0),
                emoteDown = Input.GetKeyDown(KeyCode.E),
                tier40Down = Input.GetKeyDown(KeyCode.Alpha1),
                tier100Down = Input.GetKeyDown(KeyCode.Alpha2)
            };

            if (Input.GetMouseButtonDown(0))
            {
                _pointerHoldStartedAt = Time.unscaledTime;
                _pointerHoldEmitted = false;
            }
            if (!Input.GetMouseButton(0))
            {
                _pointerHoldStartedAt = -1f;
                _pointerHoldEmitted = false;
            }
            if (_pointerHoldStartedAt >= 0f && !_pointerHoldEmitted && Time.unscaledTime - _pointerHoldStartedAt >= 0.75f)
            {
                frame.contextualHold = true;
                _pointerHoldEmitted = true;
            }

            if (Input.touchCount > 0)
            {
                var primary = Input.GetTouch(0);
                frame.pointerPosition = primary.position;
                frame.pointerDown = primary.phase == TouchPhase.Began || primary.phase == TouchPhase.Moved || primary.phase == TouchPhase.Stationary;
                frame.pointerDelta = primary.deltaPosition;
                if (primary.phase == TouchPhase.Began)
                {
                    frame.contextualDown = true;
                    frame.emoteDown = Input.touchCount >= 2;
                    _touchHoldStartedAt = Time.unscaledTime;
                    _touchHoldEmitted = false;
                }
                if (primary.phase == TouchPhase.Ended || primary.phase == TouchPhase.Canceled)
                {
                    _touchHoldStartedAt = -1f;
                    _touchHoldEmitted = false;
                }
                if (_touchHoldStartedAt >= 0f && !_touchHoldEmitted && Time.unscaledTime - _touchHoldStartedAt >= 0.75f)
                {
                    frame.contextualHold = true;
                    _touchHoldEmitted = true;
                }

                if (Input.touchCount >= 2)
                {
                    var first = Input.GetTouch(0).position;
                    var second = Input.GetTouch(1).position;
                    var distance = Vector2.Distance(first, second);
                    if (_lastPinchDistance > 0f)
                    {
                        frame.pinchDelta = (distance - _lastPinchDistance) / Mathf.Max(1f, Screen.height) * 8f;
                    }
                    _lastPinchDistance = distance;
                }
                else
                {
                    _lastPinchDistance = 0f;
                }
            }

            Current = frame;
            EmitActions(frame);
        }

        private void EmitActions(SpikeInputFrame frame)
        {
            if (frame.move.sqrMagnitude > 0.001f)
            {
                ActionProduced?.Invoke(new SpikeInputAction
                {
                    kind = SpikeInputKind.Move,
                    x = Mathf.Clamp(frame.move.x, -1f, 1f),
                    y = Mathf.Clamp(frame.move.y, -1f, 1f),
                    value = Mathf.Clamp01(frame.move.magnitude),
                    clientTimeMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
                });
            }

            if (frame.contextualDown)
            {
                EmitPointerOrContextual(frame);
            }

            if (frame.contextualHold)
            {
                ActionProduced?.Invoke(new SpikeInputAction
                {
                    kind = SpikeInputKind.ContextualHold,
                    value = 0.75f,
                    clientTimeMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
                });
            }

            if (frame.pointerDelta.sqrMagnitude > 0.001f)
            {
                ActionProduced?.Invoke(new SpikeInputAction
                {
                    kind = SpikeInputKind.Hover,
                    screenX = frame.pointerPosition.x,
                    screenY = frame.pointerPosition.y,
                    clientTimeMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
                });
            }

            if (Mathf.Abs(frame.wheel) > 0.001f || Mathf.Abs(frame.pinchDelta) > 0.001f)
            {
                ActionProduced?.Invoke(new SpikeInputAction
                {
                    kind = SpikeInputKind.CameraZoom,
                    value = Mathf.Abs(frame.wheel) > 0.001f ? frame.wheel : frame.pinchDelta,
                    clientTimeMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
                });
            }

            if (frame.emoteDown)
            {
                ActionProduced?.Invoke(new SpikeInputAction
                {
                    kind = SpikeInputKind.Emote,
                    clientTimeMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
                });
            }
        }

        private void EmitPointerOrContextual(SpikeInputFrame frame)
        {
            ActionProduced?.Invoke(new SpikeInputAction
            {
                kind = SpikeInputKind.Select,
                screenX = frame.pointerPosition.x,
                screenY = frame.pointerPosition.y,
                clientTimeMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
            });
        }
    }
}
