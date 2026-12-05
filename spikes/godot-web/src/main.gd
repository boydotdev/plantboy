extends Node3D

# PB-ENGINE-COMPARE-1 is deliberately presentation-only here. Godot receives regularly sampled
# positions, holds discrete state on sample boundaries, and renders the interval between samples.
# It never owns simulation state, collision, random rolls, or an authority clock.
const TILE_COLUMNS := 14
const TILE_ROWS := 10
const WALKABLE_TILE_COUNT := TILE_COLUMNS * TILE_ROWS
const SNAPSHOT_INTERVAL_SECONDS := 0.050
const SOLO_PRESENTATION_DELAY_MS := 33
const ROOM_PRESENTATION_DELAY_MS := 100
const ZOOM_LEVELS := [2, 3, 4]
const KIND_ORDER := ["actor", "plant", "device", "hazard", "pickup", "vfx", "indicator"]
const TIER_COUNTS := {
	"L40": {"actor": 2, "plant": 25, "device": 6, "hazard": 3, "pickup": 2, "vfx": 1, "indicator": 1},
	"L100": {"actor": 4, "plant": 60, "device": 16, "hazard": 8, "pickup": 4, "vfx": 4, "indicator": 4}
}

const GROUND_SCENE: PackedScene = preload("res://assets/tile_meadow_ground_1_lod0.glb")
const TILLED_SCENE: PackedScene = preload("res://assets/tile_uni_tilled_dry_lod0.glb")
const HERO_SCENE: PackedScene = preload("res://assets/char_plantboy_lod0.glb")
const WELL_SCENE: PackedScene = preload("res://assets/dev_well_lod0.glb")
const SPROUT_SCENE: PackedScene = preload("res://assets/plant_sproutling_s1_lod0.glb")
const MATURE_SCENE: PackedScene = preload("res://assets/plant_sproutling_s4_lod0.glb")
const WILT_SCENE: PackedScene = preload("res://assets/plant_sproutling_wilt_lod0.glb")
const HUSK_SCENE: PackedScene = preload("res://assets/plant_sproutling_husk_lod0.glb")

var camera: Camera3D
var dynamic_root: Node3D
var selection_marker: MeshInstance3D
var warning_marker: MeshInstance3D
var urgent_marker: MeshInstance3D
var status_label: Label
var tier_label: Label
var trace_label: Label
var metrics_label: Label
var controls_label: Label

var dynamic_entities: Array[Dictionary] = []
var snapshot_accumulator := 0.0
var snapshot_tick := 0
var trace_elapsed := 0.0
var hud_accumulator := 0.0
var camera_pan := Vector3.ZERO
var zoom_index := 0
var active_touches: Dictionary = {}
var touch_starts: Dictionary = {}
var last_pinch_distance := -1.0
var frame_intervals_ms: Array[float] = []
var input_to_display_ms: Array[float] = []
var input_mark_us := -1
var last_frame_us := 0
var bridge_status := "bridge pending"
var js_bridge: JavaScriptObject
var bridge_callback: JavaScriptObject


func _ready() -> void:
	_create_environment()
	_create_camera()
	_build_static_garden()
	dynamic_root = Node3D.new()
	dynamic_root.name = "DynamicPresentationEntities"
	add_child(dynamic_root)
	_create_hud()
	_set_tier("L40")
	call_deferred("_request_bridge_round_trip")


func _process(delta: float) -> void:
	_record_display_frame(delta)
	trace_elapsed += delta
	snapshot_accumulator += delta
	while snapshot_accumulator >= SNAPSHOT_INTERVAL_SECONDS:
		snapshot_accumulator -= SNAPSHOT_INTERVAL_SECONDS
		_advance_snapshot()
	_apply_interpolation(clampf(snapshot_accumulator / SNAPSHOT_INTERVAL_SECONDS, 0.0, 1.0))
	_update_keyboard_camera(delta)
	_update_camera()
	_record_input_to_display()
	hud_accumulator += delta
	if hud_accumulator >= 0.15:
		hud_accumulator = 0.0
		_update_hud()


func _create_environment() -> void:
	var world_environment := WorldEnvironment.new()
	var environment := Environment.new()
	environment.background_mode = Environment.BG_COLOR
	environment.background_color = Color("0d181a")
	environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	environment.ambient_light_color = Color("b9dbca")
	environment.ambient_light_energy = 0.82
	environment.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	world_environment.environment = environment
	add_child(world_environment)

	var key_light := DirectionalLight3D.new()
	key_light.rotation_degrees = Vector3(-57.0, -34.0, 0.0)
	key_light.light_color = Color("ffe0a8")
	key_light.light_energy = 1.6
	key_light.shadow_enabled = true
	add_child(key_light)

	var fill_light := DirectionalLight3D.new()
	fill_light.rotation_degrees = Vector3(-42.0, 135.0, 0.0)
	fill_light.light_color = Color("8ac8c7")
	fill_light.light_energy = 0.55
	add_child(fill_light)


func _create_camera() -> void:
	camera = Camera3D.new()
	camera.name = "IsometricCamera"
	camera.projection = Camera3D.PROJECTION_ORTHOGONAL
	camera.near = 0.1
	add_child(camera)
	_update_camera()


func _build_static_garden() -> void:
	var static_root := Node3D.new()
	static_root.name = "Canonical140TileIsland"
	add_child(static_root)
	for z in range(TILE_ROWS):
		for x in range(TILE_COLUMNS):
			var ground := GROUND_SCENE.instantiate() as Node3D
			ground.name = "Ground_%02d_%02d" % [x, z]
			ground.position = Vector3(float(x), 0.0, float(z))
			static_root.add_child(ground)
			if _is_starter_plot(x, z):
				var plot := TILLED_SCENE.instantiate() as Node3D
				plot.name = "Plot_%02d_%02d" % [x, z]
				plot.position = Vector3(float(x), 0.071, float(z))
				static_root.add_child(plot)

	var well := WELL_SCENE.instantiate() as Node3D
	well.name = "Structure_Well"
	well.position = Vector3(6.0, 0.12, 4.0)
	static_root.add_child(well)

	# The markers keep selection, warning, urgent-target, and shadow work visible in the isolated
	# fixture without inventing a new game-state renderer.
	selection_marker = _make_disc("Selection", Color("f4d06f"), 0.49, 0.028)
	selection_marker.position = Vector3(6.0, 0.145, 5.0)
	static_root.add_child(selection_marker)
	warning_marker = _make_disc("Warning", Color("e76f51"), 0.25, 0.02)
	warning_marker.position = Vector3(3.0, 0.15, 3.0)
	static_root.add_child(warning_marker)
	urgent_marker = _make_disc("UrgentTarget", Color("ffcc67"), 0.31, 0.024)
	urgent_marker.position = Vector3(10.0, 0.15, 7.0)
	static_root.add_child(urgent_marker)
	for shadow_index in range(4):
		var shadow := _make_disc("ShadowMarker_%d" % shadow_index, Color(0.03, 0.06, 0.055, 0.42), 0.32, 0.012)
		shadow.position = Vector3(float(2 + shadow_index * 3), 0.08, 7.5)
		static_root.add_child(shadow)


func _make_disc(marker_name: String, color: Color, radius: float, height: float) -> MeshInstance3D:
	var marker := MeshInstance3D.new()
	marker.name = marker_name
	var mesh := CylinderMesh.new()
	mesh.top_radius = radius
	mesh.bottom_radius = radius
	mesh.height = height
	marker.mesh = mesh
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	marker.material_override = material
	return marker


func _is_starter_plot(x: int, z: int) -> bool:
	return x >= 6 and x <= 8 and z >= 4 and z <= 6


func _create_hud() -> void:
	var layer := CanvasLayer.new()
	layer.name = "SpikeHud"
	add_child(layer)
	var panel := PanelContainer.new()
	panel.position = Vector2(16.0, 16.0)
	panel.custom_minimum_size = Vector2(330.0, 0.0)
	var panel_style := StyleBoxFlat.new()
	panel_style.bg_color = Color(0.035, 0.10, 0.10, 0.9)
	panel_style.border_color = Color("6fa88f")
	panel_style.set_border_width_all(1)
	panel_style.set_corner_radius_all(10)
	panel_style.content_margin_left = 14.0
	panel_style.content_margin_right = 14.0
	panel_style.content_margin_top = 12.0
	panel_style.content_margin_bottom = 12.0
	panel.add_theme_stylebox_override("panel", panel_style)
	layer.add_child(panel)

	var stack := VBoxContainer.new()
	stack.add_theme_constant_override("separation", 7)
	panel.add_child(stack)
	var title := _make_label("PLANTBOY / GODOT WEB", Color("f7d99a"))
	title.add_theme_font_size_override("font_size", 18)
	stack.add_child(title)
	tier_label = _make_label("", Color("e6f2db"))
	stack.add_child(tier_label)
	status_label = _make_label("", Color("a9d8d1"))
	stack.add_child(status_label)
	trace_label = _make_label("", Color("d8ead0"))
	stack.add_child(trace_label)
	metrics_label = _make_label("", Color("c6d7d0"))
	stack.add_child(metrics_label)
	controls_label = _make_label("", Color("f5c87d"))
	controls_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	stack.add_child(controls_label)

	var buttons := HBoxContainer.new()
	buttons.add_theme_constant_override("separation", 6)
	stack.add_child(buttons)
	var l40_button := _make_button("L40")
	l40_button.pressed.connect(_set_tier.bind("L40"))
	buttons.add_child(l40_button)
	var l100_button := _make_button("L100")
	l100_button.pressed.connect(_set_tier.bind("L100"))
	buttons.add_child(l100_button)
	var bridge_button := _make_button("Bridge round trip")
	bridge_button.pressed.connect(_request_bridge_round_trip)
	buttons.add_child(bridge_button)
	_update_hud()


func _make_label(value: String, color: Color) -> Label:
	var label := Label.new()
	label.text = value
	label.modulate = color
	label.custom_minimum_size = Vector2(302.0, 0.0)
	return label


func _make_button(text_value: String) -> Button:
	var button := Button.new()
	button.text = text_value
	button.custom_minimum_size = Vector2(68.0, 44.0)
	button.tooltip_text = text_value
	return button


func _set_tier(tier: String) -> void:
	for child in dynamic_root.get_children():
		child.queue_free()
	dynamic_entities.clear()
	var counts: Dictionary = TIER_COUNTS[tier]
	var ordinal := 0
	for kind_index in range(KIND_ORDER.size()):
		var kind: String = KIND_ORDER[kind_index]
		var count := int(counts[kind])
		for local_index in range(count):
			var node := _instance_for_kind(kind, local_index)
			node.name = "%s_%03d" % [kind.capitalize(), local_index]
			var base := _dynamic_position(ordinal, kind_index)
			node.position = base
			dynamic_root.add_child(node)
			dynamic_entities.append({
				"kind": kind,
				"node": node,
				"base": base,
				"previous": base,
				"next": base,
				"phase": float(ordinal) * 0.43 + float(kind_index) * 0.73
			})
			ordinal += 1
	bridge_status = "%s loaded; %d dynamic entities" % [tier, ordinal]
	_update_hud()


func _instance_for_kind(kind: String, ordinal: int) -> Node3D:
	var scene: PackedScene
	match kind:
		"actor":
			scene = HERO_SCENE
		"plant":
			match ordinal % 4:
				0: scene = SPROUT_SCENE
				1: scene = MATURE_SCENE
				2: scene = WILT_SCENE
				_: scene = HUSK_SCENE
		"device":
			scene = WELL_SCENE
		"hazard":
			scene = WILT_SCENE if ordinal % 2 == 0 else HUSK_SCENE
		"pickup":
			scene = SPROUT_SCENE
		"vfx":
			scene = MATURE_SCENE
		"indicator":
			scene = HERO_SCENE
		_:
			scene = SPROUT_SCENE
	var instance := scene.instantiate() as Node3D
	if kind == "pickup":
		instance.scale = Vector3.ONE * 0.52
	elif kind == "vfx":
		instance.scale = Vector3.ONE * 0.36
	elif kind == "indicator":
		instance.scale = Vector3.ONE * 0.42
	return instance


func _dynamic_position(ordinal: int, kind_index: int) -> Vector3:
	# 17 is coprime with 140, so the first 100 entities occupy distinct tiles.
	var tile_index := (ordinal * 17 + kind_index * 23) % WALKABLE_TILE_COUNT
	var x := tile_index % TILE_COLUMNS
	var z := int(tile_index / TILE_COLUMNS)
	return Vector3(float(x), 0.12, float(z))


func _advance_snapshot() -> void:
	snapshot_tick += 1
	for entity in dynamic_entities:
		entity["previous"] = entity["next"]
		entity["next"] = _snapshot_target(entity)
		var node: Node3D = entity["node"]
		var kind: String = entity["kind"]
		# Rotation is a discrete presentation token: it only changes at a 20 Hz sample boundary.
		if kind == "actor" or kind == "hazard":
			node.rotation.y = fmod(float(snapshot_tick) * 0.21 + float(entity["phase"]), TAU)


func _snapshot_target(entity: Dictionary) -> Vector3:
	var base: Vector3 = entity["base"]
	var kind: String = entity["kind"]
	var phase: float = entity["phase"]
	var sample_time := float(snapshot_tick) * SNAPSHOT_INTERVAL_SECONDS
	match kind:
		"actor":
			return base + Vector3(sin(sample_time * 1.3 + phase) * 0.42, 0.0, cos(sample_time * 1.3 + phase) * 0.42)
		"pickup":
			return base + Vector3(sin(sample_time * 1.8 + phase) * 0.13, 0.08 + abs(sin(sample_time * 2.4 + phase)) * 0.16, 0.0)
		"vfx":
			return base + Vector3(0.0, 0.18 + abs(sin(sample_time * 3.1 + phase)) * 0.32, 0.0)
		"indicator":
			return base + Vector3(0.0, 0.08 + abs(sin(sample_time * 2.0 + phase)) * 0.10, 0.0)
		_:
			return base


func _apply_interpolation(alpha: float) -> void:
	for entity in dynamic_entities:
		var node: Node3D = entity["node"]
		var previous: Vector3 = entity["previous"]
		var next: Vector3 = entity["next"]
		node.position = previous.lerp(next, alpha)
	warning_marker.visible = int(trace_elapsed) % 6 < 3
	urgent_marker.scale = Vector3.ONE * (0.88 + 0.16 * abs(sin(trace_elapsed * 2.0)))


func _update_keyboard_camera(delta: float) -> void:
	var direction := Vector3.ZERO
	if Input.is_key_pressed(KEY_A) or Input.is_key_pressed(KEY_LEFT):
		direction.x -= 1.0
	if Input.is_key_pressed(KEY_D) or Input.is_key_pressed(KEY_RIGHT):
		direction.x += 1.0
	if Input.is_key_pressed(KEY_W) or Input.is_key_pressed(KEY_UP):
		direction.z -= 1.0
	if Input.is_key_pressed(KEY_S) or Input.is_key_pressed(KEY_DOWN):
		direction.z += 1.0
	if direction.length_squared() > 0.0:
		camera_pan += direction.normalized() * delta * 5.2
		_mark_input()


func _update_camera() -> void:
	var focus := Vector3((TILE_COLUMNS - 1) * 0.5, 0.0, (TILE_ROWS - 1) * 0.5) + camera_pan
	camera.position = focus + Vector3(12.4, 15.5, 12.4)
	camera.look_at(focus, Vector3.UP)
	camera.size = 32.0 / float(ZOOM_LEVELS[zoom_index])


func _change_zoom(direction: int) -> void:
	zoom_index = clampi(zoom_index + direction, 0, ZOOM_LEVELS.size() - 1)
	_mark_input()
	_update_hud()


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey:
		var key_event := event as InputEventKey
		if key_event.pressed and not key_event.echo:
			match key_event.keycode:
				KEY_1: _set_tier("L40")
				KEY_2: _set_tier("L100")
				KEY_Q, KEY_MINUS: _change_zoom(-1)
				KEY_E, KEY_EQUAL, KEY_PLUS: _change_zoom(1)
				KEY_R: _request_bridge_round_trip()
				_: pass
			_mark_input()
		return
	if event is InputEventMouseButton:
		var mouse_button := event as InputEventMouseButton
		if mouse_button.pressed and mouse_button.button_index == MOUSE_BUTTON_LEFT:
			_select_screen_point(mouse_button.position)
			_mark_input()
		elif mouse_button.button_index == MOUSE_BUTTON_WHEEL_UP:
			_change_zoom(1)
		elif mouse_button.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			_change_zoom(-1)
		return
	if event is InputEventMouseMotion:
		var mouse_motion := event as InputEventMouseMotion
		_update_hover(mouse_motion.position)
		return
	if event is InputEventScreenTouch:
		var touch := event as InputEventScreenTouch
		if touch.pressed:
			active_touches[touch.index] = touch.position
			touch_starts[touch.index] = touch.position
		else:
			var started: Variant = touch_starts.get(touch.index)
			if started is Vector2 and (started as Vector2).distance_to(touch.position) < 14.0:
				_select_screen_point(touch.position)
			active_touches.erase(touch.index)
			touch_starts.erase(touch.index)
			if active_touches.size() < 2:
				last_pinch_distance = -1.0
		_mark_input()
		return
	if event is InputEventScreenDrag:
		var drag := event as InputEventScreenDrag
		active_touches[drag.index] = drag.position
		if active_touches.size() == 1:
			camera_pan += Vector3(-drag.relative.x, 0.0, -drag.relative.y) * 0.018
		elif active_touches.size() >= 2:
			_update_pinch_zoom()
		_mark_input()


func _update_pinch_zoom() -> void:
	var identifiers: Array = active_touches.keys()
	if identifiers.size() < 2:
		return
	var first: Vector2 = active_touches[identifiers[0]]
	var second: Vector2 = active_touches[identifiers[1]]
	var distance := first.distance_to(second)
	if last_pinch_distance > 0.0:
		if distance - last_pinch_distance > 26.0:
			_change_zoom(1)
		elif last_pinch_distance - distance > 26.0:
			_change_zoom(-1)
	last_pinch_distance = distance


func _select_screen_point(screen_point: Vector2) -> void:
	var ray_origin := camera.project_ray_origin(screen_point)
	var ray_direction := camera.project_ray_normal(screen_point)
	if abs(ray_direction.y) < 0.0001:
		return
	var hit_distance := -ray_origin.y / ray_direction.y
	if hit_distance < 0.0:
		return
	var hit := ray_origin + ray_direction * hit_distance
	var tile_x := clampi(roundi(hit.x), 0, TILE_COLUMNS - 1)
	var tile_z := clampi(roundi(hit.z), 0, TILE_ROWS - 1)
	selection_marker.position = Vector3(float(tile_x), 0.145, float(tile_z))
	bridge_status = "selected tile %d, %d" % [tile_x, tile_z]


func _update_hover(screen_point: Vector2) -> void:
	# Hover retains the canonical screen-to-tile path without creating candidate-owned gameplay state.
	var ray_origin := camera.project_ray_origin(screen_point)
	var ray_direction := camera.project_ray_normal(screen_point)
	if abs(ray_direction.y) >= 0.0001 and -ray_origin.y / ray_direction.y >= 0.0:
		selection_marker.modulate = Color(1.0, 1.0, 1.0, 0.88)


func _request_bridge_round_trip() -> void:
	if not OS.has_feature("web"):
		bridge_status = "native preview: Web bridge unavailable (expected)"
		_update_hud()
		return
	js_bridge = JavaScriptBridge.get_interface("PlantboyGodotBridge")
	if js_bridge == null:
		bridge_status = "bridge failed: page interface missing"
		_update_hud()
		return
	bridge_callback = JavaScriptBridge.create_callback(_on_bridge_round_trip)
	var request := {
		"kind": "godot-web-spike-round-trip",
		"requestId": "sample-%d" % snapshot_tick,
		"contract": "PresentationReadModel + normalized InputAction boundary"
	}
	bridge_status = "bridge request queued"
	js_bridge.roundTrip(JSON.stringify(request), bridge_callback)
	_update_hud()


func _on_bridge_round_trip(args: Array) -> void:
	if args.is_empty():
		bridge_status = "bridge failed: empty callback"
		_update_hud()
		return
	var response: Variant = JSON.parse_string(str(args[0]))
	if response is Dictionary:
		var reply: Dictionary = response
		bridge_status = "bridge ack #%d · %s · %.2f ms startup" % [int(reply.get("ordinal", 0)), str(reply.get("origin", "unknown")), float(reply.get("startupMs", 0.0))]
	else:
		bridge_status = "bridge failed: invalid response"
	_update_hud()


func _record_display_frame(delta: float) -> void:
	var now_us := Time.get_ticks_usec()
	if last_frame_us > 0:
		_append_capped(frame_intervals_ms, delta * 1000.0)
	last_frame_us = now_us


func _mark_input() -> void:
	if input_mark_us < 0:
		input_mark_us = Time.get_ticks_usec()


func _record_input_to_display() -> void:
	if input_mark_us < 0:
		return
	var elapsed_ms := float(Time.get_ticks_usec() - input_mark_us) / 1000.0
	_append_capped(input_to_display_ms, elapsed_ms)
	input_mark_us = -1


func _append_capped(samples: Array[float], value: float) -> void:
	samples.append(value)
	if samples.size() > 7200:
		samples.pop_front()


func _percentile(samples: Array[float], percentile: float) -> float:
	if samples.is_empty():
		return 0.0
	var sorted := samples.duplicate()
	sorted.sort()
	var index := clampi(int(ceil(float(sorted.size()) * percentile)) - 1, 0, sorted.size() - 1)
	return sorted[index]


func _count_above(samples: Array[float], threshold: float) -> int:
	var count := 0
	for value in samples:
		if value > threshold:
			count += 1
	return count


func _update_hud() -> void:
	var active_tier := "L100" if dynamic_entities.size() == 100 else "L40"
	tier_label.text = "%s · 14 × 10 isometric island · %d dynamic · 20 Hz samples" % [active_tier, dynamic_entities.size()]
	status_label.text = bridge_status
	trace_label.text = "PB-ENGINE-COMPARE-1 trace %s · solo delay %d ms / room-shaped %d ms" % [_trace_phase(), SOLO_PRESENTATION_DELAY_MS, ROOM_PRESENTATION_DELAY_MS]
	var frame_p95 := _percentile(frame_intervals_ms, 0.95)
	var frame_p99 := _percentile(frame_intervals_ms, 0.99)
	var input_p95 := _percentile(input_to_display_ms, 0.95)
	metrics_label.text = "diagnostic: %d frame samples · p95 %.2f ms · p99 %.2f ms · %d long · %d severe · input→next display p95 %.2f ms" % [frame_intervals_ms.size(), frame_p95, frame_p99, _count_above(frame_intervals_ms, 33.333), _count_above(frame_intervals_ms, 50.0), input_p95]
	controls_label.text = "1/2 tier · WASD/arrows pan · Q/E or wheel zoom · click/tap select · pinch zoom · R bridge. Diagnostics are not physical input-to-photon results."


func _trace_phase() -> String:
	var second := fmod(trace_elapsed, 120.0)
	if second < 30.0:
		return "0–30 keyboard"
	if second < 60.0:
		return "30–60 pointer"
	if second < 90.0:
		return "60–90 touch"
	return "90–120 mixed"
