extends Node3D

# Godot owns presentation resources only. TypeScript supplies accepted authority samples from the
# real solo Worker or room authority. This script contains no input, gameplay clock, physics, RNG,
# networking, persistence, command generation, or state transition logic.
const BRIDGE_VERSION := "plantboy-godot-bridge-v2"
const MAX_ENCODED_BYTES := 1_048_576
const MAX_CONTROL_BYTES := 16_384
const MAX_RECORDS := 1024
const MAX_DELTA_CHANGES := 1024
const MAX_EVENTS := 128
const MAX_URGENT_TARGETS := 128
const MAX_QUEUED_AUTHORITY_SAMPLES := 8
const MAX_PENDING_EVENTS := MAX_EVENTS * MAX_QUEUED_AUTHORITY_SAMPLES
const MAX_CALLS_PER_SECOND := 120
const MAX_IDENTIFIER_LENGTH := 160
const MAX_RUN_ID_LENGTH := 160
const MAX_EVENT_DETAIL_LENGTH := 1024
const MAX_ERROR_MESSAGE_LENGTH := 1024
const MAX_FOCUS_VERB_LENGTH := 80
const MAX_VIEWPORT_DIMENSION := 16_384.0
const MAX_PRESENTATION_DELAY_MS := 1000.0
const MAX_SAFE_INTEGER := 9_007_199_254_740_991.0
const MAX_POOL_PER_RESOURCE := 192
const MAX_EFFECT_POOL := 48
const CULL_MARGIN_METERS := 2.5
const CULL_CAMERA_STEP_METERS := 0.25
const CULL_SIZE_STEP_METERS := 0.1
const CAMERA_PIXELS_PER_METER_AT_ZOOM_ONE := 22.627416998
const CAMERA_OFFSET := Vector3(12.0, 9.797959, 12.0)
const SQRT_HALF := 0.707106781
const ISO_GROUND_VERTICAL := 0.353553391
const ISO_ELEVATION_VERTICAL := 0.866025404
# TypeScript projects one logical elevation unit by 8 px at zoom one. Scaling only the logical
# elevation coordinate preserves that contract while proof-model dimensions remain in meters.
const ELEVATION_WORLD_SCALE := 0.408248290

const SNAPSHOT_REASONS := ["initial", "run_changed", "resync", "resumed"]
const RECORD_KINDS := [
	"ground", "plot", "plant", "actor", "device", "structure", "hazard", "pickup", "vfx", "indicator"
]
const ANIMATED_RECORD_KINDS := ["actor", "plant", "pickup", "hazard", "vfx", "indicator"]
const FACING_VALUES := ["", "se", "sw", "ne", "nw"]

const RESOURCE_SCENES: Dictionary = {
	"char_plantboy": preload("res://assets/char_plantboy_lod0.glb"),
	"dev_well": preload("res://assets/dev_well_lod0.glb"),
	"plant_sproutling_husk": preload("res://assets/plant_sproutling_husk_lod0.glb"),
	"plant_sproutling_s1": preload("res://assets/plant_sproutling_s1_lod0.glb"),
	"plant_sproutling_s4": preload("res://assets/plant_sproutling_s4_lod0.glb"),
	"plant_sproutling_wilt": preload("res://assets/plant_sproutling_wilt_lod0.glb"),
	"tile_meadow_ground_1": preload("res://assets/tile_meadow_ground_1_lod0.glb"),
	"tile_uni_tilled_dry": preload("res://assets/tile_uni_tilled_dry_lod0.glb")
}

const PROCEDURAL_RESOURCES: Dictionary = {
	"procedural_warning": true,
	"procedural_vfx": true,
	"procedural_pickup": true,
	"procedural_indicator": true
}

var camera: Camera3D
var presentation_root: Node3D
var record_root: Node3D
var marker_root: Node3D
var effect_root: Node3D
var focus_marker: Node3D
var hover_marker: Node3D
var urgent_markers: Array[Node3D] = []

# The newest accepted authority truth is separate from the delayed state currently on screen.
var authoritative_records: Dictionary = {}
var record_timelines: Dictionary = {}
var display_records: Dictionary = {}
var display_sample_times: Dictionary = {}
var dirty_timeline_ids: Array[String] = []
var dirty_timeline_set: Dictionary = {}
var animated_record_ids: Array[String] = []
var animated_record_set: Dictionary = {}
var authority_samples: Array[Dictionary] = []
var pending_events: Array[Dictionary] = []

var presentation_nodes: Dictionary = {}
var node_pools: Dictionary = {}
var active_effects: Array[Node3D] = []
var effect_pool: Array[Node3D] = []
var bridge: JavaScriptObject
var inbound_callback: JavaScriptObject
var call_times_ms: Array[float] = []

var last_bridge_sequence := 0
var last_authority_tick := -1
var last_event_sequence := -1
var active_schema_revision := -1
var active_run_id := ""
var has_authority_baseline := false
var last_authority_sample_time_ms := -1.0
var last_authority_received_local_ms := 0.0
var presentation_delay_ms := 0.0
var accepted_authority_messages := 0
var rejected_messages := 0
var parse_apply_ms := 0.0
var metrics_due := false

# Engine-owned render-loop and authority-tracking counters. These prove, from the metrics lane,
# that the engine stayed active, consumed every ordered event, and rendered from the latest valid
# authority pair without advancing discrete state before its authority sample time.
var render_frame_count := 0
var accepted_event_count := 0
var applied_event_count := 0
var discrete_state_apply_count := 0
var discrete_state_early_applies := 0
var last_discrete_state_sample_time_ms := -1.0
var last_render_before_authority_tick := -1
var last_render_after_authority_tick := -1
var last_render_sample_time_ms := -1.0
var last_render_frame_time_ms := -1.0

var awaiting_resync := false
var resync_request_sent := false
var resume_snapshot_required := false
var suspended := false
var destroyed := false
var fatal_incompatibility := false
var handling_message := false
var reduced_motion := false
var last_error_code := ""

var immediate_hover_tile: Variant = null
var has_immediate_hover := false
var viewport_css := Vector2(1280.0, 720.0)
var viewport_dpr := 1.0
var camera_focus := Vector3.ZERO
var last_cull_camera_focus := Vector3(INF, INF, INF)
var last_cull_camera_size := INF
var last_cull_viewport := Vector2(INF, INF)
var visible_record_count := 0
var culled_record_count := 0


func _ready() -> void:
	_create_environment()
	_create_camera()
	presentation_root = Node3D.new()
	presentation_root.name = "Presentation"
	add_child(presentation_root)
	record_root = Node3D.new()
	record_root.name = "Records"
	presentation_root.add_child(record_root)
	marker_root = Node3D.new()
	marker_root.name = "Targeting"
	presentation_root.add_child(marker_root)
	effect_root = Node3D.new()
	effect_root.name = "AuthorityEventEffects"
	presentation_root.add_child(effect_root)
	_create_target_markers()
	if not OS.has_feature("web"):
		return
	bridge = JavaScriptBridge.get_interface("PlantboyGodotBridge")
	if bridge == null:
		return
	inbound_callback = JavaScriptBridge.create_callback(_on_host_message)
	var registered: Variant = bridge.register(BRIDGE_VERSION, inbound_callback)
	if registered != true:
		_emit_error("bridge_registration_rejected", "The browser rejected the bridge registration.", true)
		return
	_emit({
		"kind": "ready",
		"protocolVersion": BRIDGE_VERSION,
		"engine": "Godot",
		"engineVersion": str(Engine.get_version_info().get("string", "unknown")).left(MAX_IDENTIFIER_LENGTH)
	})


func _exit_tree() -> void:
	if bridge != null:
		bridge.unregister(BRIDGE_VERSION)
	inbound_callback = null
	bridge = null


func _process(_delta: float) -> void:
	if suspended or destroyed or fatal_incompatibility or authority_samples.is_empty():
		return
	render_frame_count += 1
	var local_now_ms := float(Time.get_ticks_usec()) / 1000.0
	var presentation_time_ms := (
		last_authority_sample_time_ms
		+ maxf(0.0, local_now_ms - last_authority_received_local_ms)
		- presentation_delay_ms
	)
	_render_common_state(presentation_time_ms, local_now_ms)
	_render_dirty_timelines(presentation_time_ms)
	if not reduced_motion:
		_render_animated_records(presentation_time_ms)
	_process_pending_events(presentation_time_ms)
	_update_effects(presentation_time_ms)
	_maybe_refresh_culling(false)


func _create_environment() -> void:
	var world_environment := WorldEnvironment.new()
	world_environment.name = "MeadowEnvironment"
	var environment := Environment.new()
	environment.background_mode = Environment.BG_COLOR
	environment.background_color = Color("#0b191a")
	environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	environment.ambient_light_color = Color("#b9dbc9")
	environment.ambient_light_energy = 0.72
	environment.reflected_light_source = Environment.REFLECTION_SOURCE_BG
	environment.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	world_environment.environment = environment
	add_child(world_environment)

	var key_light := DirectionalLight3D.new()
	key_light.name = "MeadowSun"
	key_light.rotation_degrees = Vector3(-57.0, -34.0, 0.0)
	key_light.light_color = Color("#ffe3ad")
	key_light.light_energy = 1.55
	key_light.shadow_enabled = true
	key_light.directional_shadow_max_distance = 40.0
	key_light.shadow_blur = 1.5
	add_child(key_light)

	var fill_light := DirectionalLight3D.new()
	fill_light.name = "MeadowFill"
	fill_light.rotation_degrees = Vector3(-38.0, 138.0, 0.0)
	fill_light.light_color = Color("#79bac0")
	fill_light.light_energy = 0.48
	add_child(fill_light)


func _create_camera() -> void:
	camera = Camera3D.new()
	camera.name = "IsometricCamera"
	camera.projection = Camera3D.PROJECTION_ORTHOGONAL
	camera.keep_aspect = Camera3D.KEEP_HEIGHT
	camera.near = 0.1
	camera.far = 80.0
	add_child(camera)
	_apply_camera_components(0.0, 0.0, 0.0, 2.0)


func _create_target_markers() -> void:
	focus_marker = _make_ring_marker(Color("#b8ff8a"), 0.43, 0.055)
	focus_marker.name = "AuthorityFocus"
	focus_marker.visible = false
	marker_root.add_child(focus_marker)
	hover_marker = _make_ring_marker(Color("#ecfff4aa"), 0.48, 0.025)
	hover_marker.name = "PointerHover"
	hover_marker.visible = false
	marker_root.add_child(hover_marker)


func _on_host_message(arguments: Array) -> void:
	if destroyed or fatal_incompatibility:
		return
	var started_us := Time.get_ticks_usec()
	if handling_message:
		_reject_fatal("reentrant_bridge_message", "The browser re-entered the Godot bridge receiver.")
		_finish_message_timing(started_us)
		return
	handling_message = true
	if arguments.is_empty() or typeof(arguments[0]) != TYPE_STRING:
		_reject_fatal("invalid_bridge_payload", "The browser delivered a non-string bridge message.")
		_finish_message_timing(started_us)
		handling_message = false
		return
	var encoded: String = arguments[0]
	var encoded_bytes := encoded.to_utf8_buffer().size()
	if encoded_bytes > MAX_ENCODED_BYTES:
		_reject_fatal("bridge_message_too_large", "The presentation message exceeded its byte cap.")
		_finish_message_timing(started_us)
		handling_message = false
		return
	var local_now_ms := float(Time.get_ticks_usec()) / 1000.0
	if not _accept_call_time(local_now_ms):
		_reject_fatal("bridge_call_rate_exceeded", "The browser exceeded the bridge call-rate cap.")
		_finish_message_timing(started_us)
		handling_message = false
		return
	var parsed: Variant = JSON.parse_string(encoded)
	if not parsed is Dictionary:
		_reject_fatal("invalid_bridge_json", "The presentation message was not a JSON object.")
		_finish_message_timing(started_us)
		handling_message = false
		return
	var message: Dictionary = parsed
	if typeof(message.get("protocolVersion")) != TYPE_STRING or str(message.get("protocolVersion")) != BRIDGE_VERSION:
		_reject_fatal("unsupported_bridge_version", "The presentation message used an incompatible bridge version.")
		_finish_message_timing(started_us)
		handling_message = false
		return
	if typeof(message.get("kind")) != TYPE_STRING:
		_reject_fatal("invalid_bridge_kind", "The presentation message omitted its kind.")
		_finish_message_timing(started_us)
		handling_message = false
		return
	var kind := str(message.get("kind"))
	if kind != "snapshot" and kind != "delta" and encoded_bytes > MAX_CONTROL_BYTES:
		_reject_fatal("bridge_control_too_large", "The bridge control message exceeded its byte cap.")
		_finish_message_timing(started_us)
		handling_message = false
		return
	var sequence_value: Variant = message.get("sequence")
	if not _safe_integer(sequence_value, 1.0, MAX_SAFE_INTEGER):
		_reject_fatal("invalid_bridge_sequence", "Bridge sequence must be a positive safe integer.")
		_finish_message_timing(started_us)
		handling_message = false
		return
	var sequence := int(sequence_value)
	if sequence <= last_bridge_sequence:
		_reject_fatal("stale_bridge_sequence", "The browser repeated or regressed the bridge sequence.")
		_finish_message_timing(started_us)
		handling_message = false
		return

	var is_resync_snapshot := kind == "snapshot" and str(message.get("reason", "")) == "resync"
	var accepts_resync_jump := awaiting_resync and is_resync_snapshot
	var sequence_gap := sequence != last_bridge_sequence + 1
	if sequence_gap and not accepts_resync_jump:
		var is_destroy := kind == "lifecycle" and str(message.get("state", "")) == "destroyed"
		if kind == "resize" or kind == "lifecycle":
			if not is_destroy:
				_request_resync(sequence, "sequence_gap")
		else:
			_request_resync(sequence, "sequence_gap")
			_finish_message_timing(started_us)
			handling_message = false
			return

	if awaiting_resync and not is_resync_snapshot and kind != "resize" and kind != "lifecycle":
		rejected_messages += 1
		_finish_message_timing(started_us)
		handling_message = false
		return
	if resume_snapshot_required and kind == "delta":
		_request_resync(sequence, "resume_snapshot_missing")
		_finish_message_timing(started_us)
		handling_message = false
		return

	match kind:
		"snapshot":
			_accept_snapshot(message, sequence, local_now_ms)
		"delta":
			_accept_delta(message, sequence, local_now_ms)
		"resize":
			_accept_resize(message, sequence)
		"targeting":
			_accept_targeting_control(message, sequence)
		"lifecycle":
			_accept_lifecycle(message, sequence)
		_:
			_reject_fatal("unknown_bridge_message", "The browser sent an unsupported message kind.")
	_finish_message_timing(started_us)
	if metrics_due and not fatal_incompatibility and not destroyed:
		metrics_due = false
		_emit_metrics()
	handling_message = false


func _finish_message_timing(started_us: int) -> void:
	parse_apply_ms += float(Time.get_ticks_usec() - started_us) / 1000.0


func _accept_call_time(now_ms: float) -> bool:
	while not call_times_ms.is_empty() and now_ms - call_times_ms[0] >= 1000.0:
		call_times_ms.pop_front()
	if call_times_ms.size() >= MAX_CALLS_PER_SECOND:
		return false
	call_times_ms.append(now_ms)
	return true


func _accept_snapshot(message: Dictionary, sequence: int, local_now_ms: float) -> bool:
	if typeof(message.get("reason")) != TYPE_STRING or not SNAPSHOT_REASONS.has(str(message.get("reason"))):
		_reject_fatal("invalid_snapshot_reason", "The bridge snapshot used an invalid reason.")
		return false
	var reason := str(message.get("reason"))
	if awaiting_resync and reason != "resync":
		rejected_messages += 1
		return false
	if resume_snapshot_required and reason != "resumed" and reason != "resync":
		_reject_fatal("invalid_resume_snapshot", "Resume must be followed by a resumed or resync snapshot.")
		return false
	if not _valid_authority_fields(message):
		_reject_fatal("invalid_snapshot_authority", "The snapshot authority fields violated the bridge contract.")
		return false
	var records_value: Variant = message.get("records")
	if not records_value is Array or records_value.size() > MAX_RECORDS:
		_reject_fatal("invalid_snapshot_records", "The snapshot record collection exceeded its shape or count bound.")
		return false
	var run_id := str(message.get("runId"))
	var run_changed := has_authority_baseline and run_id != active_run_id
	if reason == "run_changed" and not run_changed:
		_reject_fatal("invalid_run_change_snapshot", "A run-change snapshot did not change the run ID.")
		return false
	if run_changed and reason != "run_changed" and reason != "resync" and reason != "resumed":
		_reject_fatal("unannounced_run_change", "A snapshot changed runs without a run-change boundary.")
		return false
	var authority_tick := int(message.get("authorityTick"))
	var schema_revision := int(message.get("readModelSchemaRevision"))
	var sample_time_ms := float(message.get("sampleTimeMs"))
	if has_authority_baseline and not run_changed:
		if schema_revision != active_schema_revision:
			_reject_fatal("incompatible_read_model_schema", "The read-model schema changed inside an active run.")
			return false
		if authority_tick < last_authority_tick or sample_time_ms < last_authority_sample_time_ms:
			_request_resync(sequence, "snapshot_cursor_regressed")
			return false

	var next_records: Dictionary = {}
	var previous_identifier := ""
	for index in range(records_value.size()):
		var record_value: Variant = records_value[index]
		if not record_value is Dictionary or not _valid_record(record_value):
			_reject_fatal("invalid_snapshot_record", "A snapshot record was malformed.")
			return false
		var record: Dictionary = record_value
		var identifier := str(record.get("id"))
		if next_records.has(identifier) or (index > 0 and identifier <= previous_identifier):
			_reject_fatal("unordered_snapshot_records", "Snapshot record IDs were duplicated or unsorted.")
			return false
		previous_identifier = identifier
		next_records[identifier] = record.duplicate(true)

	var event_cursor := -1 if run_changed or not has_authority_baseline else last_event_sequence
	var events: Array = message.get("events")
	if not _valid_ordered_events(events, event_cursor):
		_reject_fatal("invalid_snapshot_events", "Snapshot events were malformed, duplicated, or unordered.")
		return false
	var retained_pending_events := 0 if run_changed else pending_events.size()
	if retained_pending_events + events.size() > MAX_PENDING_EVENTS:
		_reject_fatal("pending_event_overflow", "The receiver event queue exceeded its bounded capacity.")
		return false

	if run_changed:
		_clear_presentation()
		pending_events.clear()
		last_event_sequence = -1
		has_immediate_hover = false
	_replace_snapshot_records(next_records, sample_time_ms)
	active_run_id = run_id
	active_schema_revision = schema_revision
	has_authority_baseline = true
	last_authority_tick = authority_tick
	last_authority_sample_time_ms = sample_time_ms
	last_authority_received_local_ms = local_now_ms
	presentation_delay_ms = float(message.get("presentationDelayMs"))
	last_bridge_sequence = sequence
	_push_authority_sample(_authority_sample(message), true)
	_apply_viewport(message.get("viewport"))
	_queue_events(events, sample_time_ms)
	if not events.is_empty():
		last_event_sequence = int(events[-1].get("sequence"))
	awaiting_resync = false
	resync_request_sent = false
	resume_snapshot_required = false
	suspended = false
	presentation_root.visible = true
	accepted_authority_messages += 1
	metrics_due = accepted_authority_messages % 60 == 0
	last_error_code = ""
	return true


func _accept_delta(message: Dictionary, sequence: int, local_now_ms: float) -> bool:
	if not has_authority_baseline:
		_request_resync(sequence, "delta_before_snapshot")
		return false
	if not _valid_authority_fields(message):
		_reject_fatal("invalid_delta_authority", "The delta authority fields violated the bridge contract.")
		return false
	if str(message.get("runId")) != active_run_id:
		_request_resync(sequence, "delta_run_mismatch")
		return false
	if int(message.get("readModelSchemaRevision")) != active_schema_revision:
		_reject_fatal("incompatible_read_model_schema", "The delta read-model schema was incompatible.")
		return false
	var base_tick_value: Variant = message.get("baseAuthorityTick")
	if not _safe_integer(base_tick_value, 0.0, MAX_SAFE_INTEGER):
		_reject_fatal("invalid_delta_base_tick", "Delta base authority tick was not a safe integer.")
		return false
	var authority_tick := int(message.get("authorityTick"))
	var sample_time_ms := float(message.get("sampleTimeMs"))
	if int(base_tick_value) != last_authority_tick or authority_tick <= last_authority_tick:
		_request_resync(sequence, "authority_tick_gap")
		return false
	if sample_time_ms < last_authority_sample_time_ms:
		_request_resync(sequence, "sample_time_regressed")
		return false

	var creates_value: Variant = message.get("creates")
	var updates_value: Variant = message.get("updates")
	var removes_value: Variant = message.get("removes")
	if not creates_value is Array or not updates_value is Array or not removes_value is Array:
		_reject_fatal("invalid_delta_changes", "Delta create, update, and remove collections must be arrays.")
		return false
	var change_count: int = creates_value.size() + updates_value.size() + removes_value.size()
	if change_count > MAX_DELTA_CHANGES:
		_reject_fatal("delta_change_overflow", "The delta exceeded its change-count bound.")
		return false

	var creates: Array[Dictionary] = []
	var updates: Array[Dictionary] = []
	var removes: Array[String] = []
	var changed_ids: Dictionary = {}
	var previous_identifier := ""
	for index in range(creates_value.size()):
		var create_value: Variant = creates_value[index]
		if not create_value is Dictionary or not _valid_record(create_value):
			_reject_fatal("invalid_delta_create", "A delta create record was malformed.")
			return false
		var create_record: Dictionary = create_value
		var identifier := str(create_record.get("id"))
		if authoritative_records.has(identifier) or changed_ids.has(identifier) or (index > 0 and identifier <= previous_identifier):
			_reject_fatal("invalid_delta_create_identity", "Delta creates were present, duplicated, or unsorted IDs.")
			return false
		previous_identifier = identifier
		changed_ids[identifier] = true
		creates.append(create_record.duplicate(true))

	previous_identifier = ""
	for index in range(updates_value.size()):
		var update_value: Variant = updates_value[index]
		if not update_value is Dictionary or not _valid_record(update_value):
			_reject_fatal("invalid_delta_update", "A delta update record was malformed.")
			return false
		var update_record: Dictionary = update_value
		var identifier := str(update_record.get("id"))
		if not authoritative_records.has(identifier) or changed_ids.has(identifier) or (index > 0 and identifier <= previous_identifier):
			_reject_fatal("invalid_delta_update_identity", "Delta updates were absent, duplicated, or unsorted IDs.")
			return false
		previous_identifier = identifier
		changed_ids[identifier] = true
		updates.append(update_record.duplicate(true))

	previous_identifier = ""
	for index in range(removes_value.size()):
		var remove_value: Variant = removes_value[index]
		if typeof(remove_value) != TYPE_STRING:
			_reject_fatal("invalid_delta_remove", "A delta remove ID was not a string.")
			return false
		var identifier := str(remove_value)
		if not _valid_identifier(identifier, false) or not authoritative_records.has(identifier) or changed_ids.has(identifier) or (index > 0 and identifier <= previous_identifier):
			_reject_fatal("invalid_delta_remove_identity", "Delta removes were absent, duplicated, or unsorted IDs.")
			return false
		previous_identifier = identifier
		changed_ids[identifier] = true
		removes.append(identifier)

	var next_record_count: int = authoritative_records.size() + creates.size() - removes.size()
	if next_record_count < 0 or next_record_count > MAX_RECORDS:
		_reject_fatal("delta_record_overflow", "The applied delta would exceed the receiver record bound.")
		return false
	var events: Array = message.get("events")
	if not _valid_ordered_events(events, last_event_sequence):
		_reject_fatal("invalid_delta_events", "Delta events were malformed, duplicated, or unordered.")
		return false
	if pending_events.size() + events.size() > MAX_PENDING_EVENTS:
		_reject_fatal("pending_event_overflow", "The receiver event queue exceeded its bounded capacity.")
		return false

	var previous_sample_time_ms := last_authority_sample_time_ms
	for record in creates:
		var identifier := str(record.get("id"))
		authoritative_records[identifier] = record
		var timeline: Array = [
			_timeline_entry(previous_sample_time_ms, null),
			_timeline_entry(sample_time_ms, record)
		]
		_trim_timeline(timeline)
		record_timelines[identifier] = timeline
		_mark_timeline_dirty(identifier)
	for record in updates:
		var identifier := str(record.get("id"))
		var previous_record: Dictionary = authoritative_records[identifier]
		var timeline: Array = record_timelines.get(identifier, [])
		_append_previous_timeline_entry(timeline, previous_sample_time_ms, previous_record)
		timeline.append(_timeline_entry(sample_time_ms, record))
		_trim_timeline(timeline)
		record_timelines[identifier] = timeline
		authoritative_records[identifier] = record
		_mark_timeline_dirty(identifier)
	for identifier in removes:
		var previous_record: Dictionary = authoritative_records[identifier]
		var timeline: Array = record_timelines.get(identifier, [])
		_append_previous_timeline_entry(timeline, previous_sample_time_ms, previous_record)
		timeline.append(_timeline_entry(sample_time_ms, null))
		_trim_timeline(timeline)
		record_timelines[identifier] = timeline
		authoritative_records.erase(identifier)
		_mark_timeline_dirty(identifier)

	last_authority_tick = authority_tick
	last_authority_sample_time_ms = sample_time_ms
	last_authority_received_local_ms = local_now_ms
	presentation_delay_ms = float(message.get("presentationDelayMs"))
	last_bridge_sequence = sequence
	_push_authority_sample(_authority_sample(message), false)
	_apply_viewport(message.get("viewport"))
	_queue_events(events, sample_time_ms)
	if not events.is_empty():
		last_event_sequence = int(events[-1].get("sequence"))
	accepted_authority_messages += 1
	metrics_due = accepted_authority_messages % 60 == 0
	last_error_code = ""
	return true


func _accept_resize(message: Dictionary, sequence: int) -> bool:
	if not _valid_viewport(message):
		_reject_fatal("invalid_resize", "The browser sent invalid viewport dimensions.")
		return false
	_apply_viewport(message)
	last_bridge_sequence = sequence
	return true


func _accept_targeting_control(message: Dictionary, sequence: int) -> bool:
	if awaiting_resync:
		rejected_messages += 1
		return false
	if not message.has("hoverTile") or not _valid_optional_position(message.get("hoverTile")):
		_reject_fatal("invalid_targeting_control", "The browser sent invalid pointer targeting geometry.")
		return false
	immediate_hover_tile = null if message.get("hoverTile") == null else message.get("hoverTile").duplicate(true)
	has_immediate_hover = true
	last_bridge_sequence = sequence
	return true


func _accept_lifecycle(message: Dictionary, sequence: int) -> bool:
	if typeof(message.get("state")) != TYPE_STRING:
		_reject_fatal("invalid_lifecycle_state", "The browser sent an invalid lifecycle state.")
		return false
	var state := str(message.get("state"))
	if state != "suspended" and state != "resumed" and state != "destroyed":
		_reject_fatal("invalid_lifecycle_state", "The browser sent an invalid lifecycle state.")
		return false
	last_bridge_sequence = sequence
	match state:
		"suspended":
			suspended = true
			presentation_root.visible = false
		"resumed":
			suspended = false
			resume_snapshot_required = true
			presentation_root.visible = true
		"destroyed":
			destroyed = true
			suspended = true
			presentation_root.visible = false
			_clear_presentation()
			authoritative_records.clear()
			authority_samples.clear()
			pending_events.clear()
	return true


func _valid_authority_fields(message: Dictionary) -> bool:
	if typeof(message.get("runId")) != TYPE_STRING or str(message.get("runId")).length() > MAX_RUN_ID_LENGTH:
		return false
	if not _safe_integer(message.get("authorityTick"), 0.0, MAX_SAFE_INTEGER):
		return false
	if not _safe_integer(message.get("readModelSchemaRevision"), 1.0, MAX_SAFE_INTEGER):
		return false
	if not _bounded_number(message.get("sampleTimeMs"), 0.0, MAX_SAFE_INTEGER):
		return false
	if not _bounded_number(message.get("presentationDelayMs"), 0.0, MAX_PRESENTATION_DELAY_MS):
		return false
	if not message.get("camera") is Dictionary or not _valid_camera(message.get("camera")):
		return false
	if not message.get("viewport") is Dictionary or not _valid_viewport(message.get("viewport")):
		return false
	if not message.get("targeting") is Dictionary or not _valid_targeting(message.get("targeting")):
		return false
	if typeof(message.get("reducedMotion")) != TYPE_BOOL:
		return false
	var events: Variant = message.get("events")
	return events is Array and events.size() <= MAX_EVENTS


func _valid_record(record: Dictionary) -> bool:
	if typeof(record.get("id")) != TYPE_STRING or typeof(record.get("kind")) != TYPE_STRING or typeof(record.get("resourceId")) != TYPE_STRING:
		return false
	var identifier := str(record.get("id"))
	var kind := str(record.get("kind"))
	var resource_id := str(record.get("resourceId"))
	if not _valid_identifier(identifier, false) or not RECORD_KINDS.has(kind) or not identifier.begins_with("%s:" % kind):
		return false
	if identifier.length() <= kind.length() + 1:
		return false
	if not _valid_identifier(resource_id, false) or (not RESOURCE_SCENES.has(resource_id) and not PROCEDURAL_RESOURCES.has(resource_id)):
		return false
	if not record.get("position") is Dictionary or not _valid_position(record.get("position")):
		return false
	if typeof(record.get("visible")) != TYPE_BOOL or not _bounded_number(record.get("opacity"), 0.0, 1.0):
		return false
	for field in ["stateToken", "frameId", "animation", "facing", "paletteSwap"]:
		if typeof(record.get(field)) != TYPE_STRING or str(record.get(field)).length() > MAX_IDENTIFIER_LENGTH:
			return false
	if not FACING_VALUES.has(str(record.get("facing"))):
		return false
	if not _safe_integer(record.get("layer"), -1_000_000.0, 1_000_000.0):
		return false
	if record.has("footprint"):
		var footprint: Variant = record.get("footprint")
		if not footprint is Dictionary:
			return false
		if not _bounded_number(footprint.get("width"), 0.0, 1024.0) or not _bounded_number(footprint.get("height"), 0.0, 1024.0):
			return false
	return true


func _valid_ordered_events(events: Array, cursor: int) -> bool:
	if events.size() > MAX_EVENTS:
		return false
	var next_cursor := cursor
	for event_value in events:
		if not event_value is Dictionary:
			return false
		var event: Dictionary = event_value
		if not _safe_integer(event.get("sequence"), 0.0, MAX_SAFE_INTEGER) or not _safe_integer(event.get("tick"), 0.0, MAX_SAFE_INTEGER):
			return false
		var sequence := int(event.get("sequence"))
		if sequence <= next_cursor:
			return false
		next_cursor = sequence
		if typeof(event.get("kind")) != TYPE_STRING or not _valid_identifier(str(event.get("kind")), false):
			return false
		if event.has("detail") and (typeof(event.get("detail")) != TYPE_STRING or str(event.get("detail")).length() > MAX_EVENT_DETAIL_LENGTH):
			return false
		if event.has("contentId") and (typeof(event.get("contentId")) != TYPE_STRING or str(event.get("contentId")).length() > MAX_IDENTIFIER_LENGTH):
			return false
		if event.has("amount") and (typeof(event.get("amount")) != TYPE_STRING or str(event.get("amount")).length() > MAX_IDENTIFIER_LENGTH):
			return false
		if event.has("playerId") and not _safe_integer(event.get("playerId"), 0.0, MAX_SAFE_INTEGER):
			return false
		if event.has("tile") and not _valid_event_tile(event.get("tile")):
			return false
	return true


func _valid_camera(value: Dictionary) -> bool:
	return (
		_valid_position(value)
		and _bounded_number(value.get("zoom"), 2.0, 4.0)
	)


func _valid_viewport(value: Dictionary) -> bool:
	return (
		_bounded_number(value.get("width"), 1.0, MAX_VIEWPORT_DIMENSION)
		and _bounded_number(value.get("height"), 1.0, MAX_VIEWPORT_DIMENSION)
		and _bounded_number(value.get("dpr"), 1.0, 2.0)
	)


func _valid_targeting(value: Dictionary) -> bool:
	if not value.has("focus") or not value.has("hoverTile") or not value.has("urgentTargets"):
		return false
	if not _valid_optional_focus(value.get("focus")) or not _valid_optional_position(value.get("hoverTile")):
		return false
	var urgent: Variant = value.get("urgentTargets")
	if not urgent is Array or urgent.size() > MAX_URGENT_TARGETS:
		return false
	for target in urgent:
		if not _valid_position(target):
			return false
	return true


func _valid_position(value: Variant) -> bool:
	return (
		value is Dictionary
		and value.has("x")
		and value.has("y")
		and value.has("elevation")
		and _finite_number(value.get("x"))
		and _finite_number(value.get("y"))
		and _finite_number(value.get("elevation"))
	)


func _valid_event_tile(value: Variant) -> bool:
	return (
		value is Dictionary
		and _safe_integer(value.get("x"), -1_000_000.0, 1_000_000.0)
		and _safe_integer(value.get("y"), -1_000_000.0, 1_000_000.0)
	)


func _valid_optional_position(value: Variant) -> bool:
	return value == null or _valid_position(value)


func _valid_optional_focus(value: Variant) -> bool:
	if value == null:
		return true
	if not value is Dictionary or not value.get("target") is Dictionary or not _valid_position(value.get("target")):
		return false
	return (
		typeof(value.get("verb")) == TYPE_STRING
		and str(value.get("verb")).length() <= MAX_FOCUS_VERB_LENGTH
		and typeof(value.get("reachable")) == TYPE_BOOL
		and _bounded_number(value.get("channelProgress"), 0.0, 1.0)
	)


func _valid_identifier(value: String, allow_empty: bool) -> bool:
	return (allow_empty or not value.is_empty()) and value.length() <= MAX_IDENTIFIER_LENGTH


func _authority_sample(message: Dictionary) -> Dictionary:
	return {
		"authorityTick": int(message.get("authorityTick")),
		"sampleTimeMs": float(message.get("sampleTimeMs")),
		"camera": message.get("camera").duplicate(true),
		"viewport": message.get("viewport").duplicate(true),
		"targeting": message.get("targeting").duplicate(true),
		"reducedMotion": bool(message.get("reducedMotion"))
	}


func _push_authority_sample(sample: Dictionary, replace: bool) -> void:
	if replace:
		authority_samples.clear()
	authority_samples.append(sample)
	while authority_samples.size() > MAX_QUEUED_AUTHORITY_SAMPLES:
		authority_samples.pop_front()


func _timeline_entry(sample_time_ms: float, record: Variant) -> Dictionary:
	return {"sampleTimeMs": sample_time_ms, "record": record}


func _append_previous_timeline_entry(timeline: Array, sample_time_ms: float, record: Dictionary) -> void:
	if timeline.is_empty():
		timeline.append(_timeline_entry(sample_time_ms, record))
		return
	var latest: Dictionary = timeline[-1]
	if float(latest.get("sampleTimeMs")) < sample_time_ms:
		timeline.append(_timeline_entry(sample_time_ms, record))


func _trim_timeline(timeline: Array) -> void:
	while timeline.size() > MAX_QUEUED_AUTHORITY_SAMPLES:
		timeline.pop_front()


func _mark_timeline_dirty(identifier: String) -> void:
	if dirty_timeline_set.has(identifier):
		return
	dirty_timeline_set[identifier] = true
	dirty_timeline_ids.append(identifier)


func _replace_snapshot_records(next_records: Dictionary, sample_time_ms: float) -> void:
	for identifier in display_records.keys():
		if not next_records.has(identifier):
			_remove_presented_record(str(identifier))
	record_timelines.clear()
	dirty_timeline_ids.clear()
	dirty_timeline_set.clear()
	authoritative_records = next_records
	for identifier_value in next_records.keys():
		var identifier := str(identifier_value)
		var record: Dictionary = next_records[identifier]
		var timeline: Array = [_timeline_entry(sample_time_ms, record)]
		record_timelines[identifier] = timeline
		_present_record_state(identifier, record, sample_time_ms, sample_time_ms)
	_maybe_refresh_culling(true)


func _render_common_state(presentation_time_ms: float, frame_local_now_ms: float) -> void:
	var before: Dictionary = authority_samples[0]
	var after: Dictionary = before
	for sample in authority_samples:
		if float(sample.get("sampleTimeMs")) <= presentation_time_ms:
			before = sample
			after = sample
		else:
			after = sample
			break
	last_render_before_authority_tick = int(before.get("authorityTick"))
	last_render_after_authority_tick = int(after.get("authorityTick"))
	last_render_sample_time_ms = float(before.get("sampleTimeMs"))
	last_render_frame_time_ms = frame_local_now_ms
	var before_camera: Dictionary = before.get("camera")
	var after_camera: Dictionary = after.get("camera")
	var alpha := 0.0
	var before_time := float(before.get("sampleTimeMs"))
	var after_time := float(after.get("sampleTimeMs"))
	if after_time > before_time:
		alpha = clampf((presentation_time_ms - before_time) / (after_time - before_time), 0.0, 1.0)
	_apply_camera_components(
		lerpf(float(before_camera.get("x")), float(after_camera.get("x")), alpha),
		lerpf(float(before_camera.get("y")), float(after_camera.get("y")), alpha),
		lerpf(float(before_camera.get("elevation")), float(after_camera.get("elevation")), alpha),
		lerpf(float(before_camera.get("zoom")), float(after_camera.get("zoom")), alpha)
	)
	_set_reduced_motion(bool(before.get("reducedMotion")), presentation_time_ms)
	_apply_targeting(before.get("targeting"), presentation_time_ms)


func _render_dirty_timelines(presentation_time_ms: float) -> void:
	var index := dirty_timeline_ids.size() - 1
	while index >= 0:
		var identifier := dirty_timeline_ids[index]
		if _render_record_timeline(identifier, presentation_time_ms):
			dirty_timeline_ids.remove_at(index)
			dirty_timeline_set.erase(identifier)
		index -= 1


func _render_record_timeline(identifier: String, presentation_time_ms: float) -> bool:
	if not record_timelines.has(identifier):
		_remove_presented_record(identifier)
		return true
	var timeline: Array = record_timelines[identifier]
	if timeline.is_empty():
		record_timelines.erase(identifier)
		_remove_presented_record(identifier)
		return true
	# A slow renderer can fall more than the bounded eight-sample retention window behind the
	# producer. In that case the first retained entry is still in the future for this display
	# frame. Keep the currently presented (or absent) state until its authority boundary instead
	# of treating that future entry as the selected discrete state.
	if presentation_time_ms < float(timeline[0].get("sampleTimeMs")):
		return false
	var selected_entry: Dictionary = timeline[0]
	var after_entry: Variant = null
	for entry_value in timeline:
		var entry: Dictionary = entry_value
		if float(entry.get("sampleTimeMs")) <= presentation_time_ms:
			selected_entry = entry
		else:
			after_entry = entry
			break
	var selected_record: Variant = selected_entry.get("record")
	if selected_record is Dictionary:
		var selected_sample_time := float(selected_entry.get("sampleTimeMs"))
		if not display_sample_times.has(identifier) or float(display_sample_times[identifier]) != selected_sample_time:
			_present_record_state(identifier, selected_record, selected_sample_time, presentation_time_ms)
		var position := _record_world_position(selected_record)
		var opacity := float(selected_record.get("opacity"))
		if after_entry is Dictionary and after_entry.get("record") is Dictionary:
			var next_time := float(after_entry.get("sampleTimeMs"))
			if next_time > selected_sample_time:
				var alpha := clampf((presentation_time_ms - selected_sample_time) / (next_time - selected_sample_time), 0.0, 1.0)
				var next_record: Dictionary = after_entry.get("record")
				position = position.lerp(_record_world_position(next_record), alpha)
				opacity = lerpf(opacity, float(next_record.get("opacity")), alpha)
		_apply_presented_motion(identifier, selected_record, position, opacity, presentation_time_ms)
	else:
		_remove_presented_record(identifier)

	var latest: Dictionary = timeline[-1]
	if presentation_time_ms < float(latest.get("sampleTimeMs")):
		return false
	var latest_record: Variant = latest.get("record")
	if latest_record is Dictionary:
		var collapsed: Array = [latest]
		record_timelines[identifier] = collapsed
	else:
		record_timelines.erase(identifier)
		_remove_presented_record(identifier)
	return true


func _render_animated_records(presentation_time_ms: float) -> void:
	for identifier in animated_record_ids:
		if dirty_timeline_set.has(identifier) or not display_records.has(identifier):
			continue
		var node: Node3D = presentation_nodes.get(identifier)
		if node == null:
			continue
		var record: Dictionary = display_records[identifier]
		_apply_record_transform(node, record, presentation_time_ms)


func _present_record_state(identifier: String, record: Dictionary, sample_time_ms: float, display_time_ms: float) -> void:
	var node := _ensure_record_node(identifier, record)
	if node == null:
		return
	discrete_state_apply_count += 1
	last_discrete_state_sample_time_ms = sample_time_ms
	if sample_time_ms > display_time_ms + 0.001:
		discrete_state_early_applies += 1
	var previous_record: Variant = display_records.get(identifier)
	var state_token := str(record.get("stateToken"))
	if not node.has_meta("stateStartedAtMs") or not previous_record is Dictionary or str(previous_record.get("stateToken")) != state_token:
		node.set_meta("stateStartedAtMs", display_time_ms)
	node.set_meta("stateToken", state_token)
	node.set_meta("frameId", str(record.get("frameId")))
	node.set_meta("animation", str(record.get("animation")))
	node.set_meta("facing", str(record.get("facing")))
	node.set_meta("layer", int(record.get("layer")))
	if record.has("footprint"):
		node.set_meta("footprint", record.get("footprint").duplicate(true))
	else:
		node.remove_meta("footprint")
	display_records[identifier] = record
	display_sample_times[identifier] = sample_time_ms
	_apply_record_palette(node, record)
	_sync_animated_record(identifier, record)
	_apply_presented_motion(identifier, record, _record_world_position(record), float(record.get("opacity")), display_time_ms)


func _ensure_record_node(identifier: String, record: Dictionary) -> Node3D:
	var resource_id := str(record.get("resourceId"))
	var node: Node3D = presentation_nodes.get(identifier)
	if node != null and str(node.get_meta("resourceId", "")) != resource_id:
		_detach_record_node(identifier)
		node = null
	if node == null:
		node = _acquire_record_node(resource_id)
		if node == null:
			_reject_fatal("missing_presentation_resource", "Godot could not acquire a validated presentation resource.")
			return null
		node.name = identifier.validate_node_name()
		presentation_nodes[identifier] = node
	return node


func _apply_presented_motion(identifier: String, record: Dictionary, base_position: Vector3, opacity: float, display_time_ms: float) -> void:
	var node: Node3D = presentation_nodes.get(identifier)
	if node == null:
		return
	node.set_meta("basePosition", base_position)
	_apply_record_opacity(node, opacity)
	_apply_record_transform(node, record, display_time_ms)
	_update_node_visibility(node, record, opacity)


func _record_world_position(record: Dictionary) -> Vector3:
	var position: Dictionary = record.get("position")
	var elevation := float(position.get("elevation")) * ELEVATION_WORLD_SCALE
	if str(record.get("kind")) == "plot":
		elevation += 0.012
	return Vector3(float(position.get("x")), elevation, float(position.get("y")))


func _sync_animated_record(identifier: String, record: Dictionary) -> void:
	var should_animate := ANIMATED_RECORD_KINDS.has(str(record.get("kind")))
	if should_animate and not animated_record_set.has(identifier):
		animated_record_set[identifier] = true
		animated_record_ids.append(identifier)
	elif not should_animate and animated_record_set.has(identifier):
		animated_record_set.erase(identifier)
		animated_record_ids.erase(identifier)


func _set_reduced_motion(next_reduced_motion: bool, display_time_ms: float) -> void:
	if reduced_motion == next_reduced_motion:
		return
	reduced_motion = next_reduced_motion
	for identifier in animated_record_ids:
		if not display_records.has(identifier):
			continue
		var node: Node3D = presentation_nodes.get(identifier)
		if node != null:
			_apply_record_transform(node, display_records[identifier], display_time_ms)


func _apply_camera_components(x: float, y: float, elevation: float, zoom: float) -> void:
	var next_focus := Vector3(x, elevation * ELEVATION_WORLD_SCALE, y)
	var next_size := maxf(2.0, viewport_css.y / (CAMERA_PIXELS_PER_METER_AT_ZOOM_ONE * zoom))
	if camera_focus.is_equal_approx(next_focus) and is_equal_approx(camera.size, next_size):
		return
	camera_focus = next_focus
	camera.position = camera_focus + CAMERA_OFFSET
	camera.look_at(camera_focus, Vector3.UP)
	camera.size = next_size


func _apply_viewport(value: Dictionary) -> void:
	var next_viewport := Vector2(float(value.get("width")), float(value.get("height")))
	var next_dpr := float(value.get("dpr"))
	if viewport_css == next_viewport and is_equal_approx(viewport_dpr, next_dpr):
		return
	viewport_css = next_viewport
	viewport_dpr = next_dpr
	last_cull_viewport = Vector2(INF, INF)


func _apply_record_transform(node: Node3D, record: Dictionary, display_time_ms: float) -> void:
	var base_position: Vector3 = node.get_meta("basePosition", Vector3.ZERO)
	var kind := str(record.get("kind"))
	var resource_id := str(record.get("resourceId"))
	var identifier := str(record.get("id"))
	var phase := display_time_ms / 1000.0 + float(abs(hash(identifier)) % 1000) / 1000.0
	var yaw := _facing_yaw(str(record.get("facing")))
	node.position = base_position
	node.rotation = Vector3(0.0, yaw, 0.0)
	node.scale = Vector3.ONE
	if not reduced_motion:
		match kind:
			"actor":
				var moving := str(record.get("animation")).contains("walk")
				if moving:
					node.position.y += abs(sin(phase * 10.0)) * 0.045
					node.rotation.z = sin(phase * 10.0) * 0.035
			"plant":
				if resource_id == "plant_sproutling_s4":
					var mature_scale := 1.0 + sin(phase * 2.5) * 0.025
					node.scale = Vector3(mature_scale, 1.0 + sin(phase * 2.5) * 0.035, mature_scale)
				elif resource_id != "plant_sproutling_husk":
					node.rotation.z = sin(phase * 1.8) * 0.035
			"pickup":
				node.position.y += 0.28 + sin(phase * 3.5) * 0.06
				node.rotation.y = phase * 1.4
			"hazard":
				node.position.y += 0.6 + sin(phase * 5.0) * 0.08
				node.rotation.y = phase * 1.8
			"vfx", "indicator":
				node.position.y += 0.45 + sin(phase * 4.0) * 0.05
				node.rotation.y = phase * 1.2
	_apply_actor_animation(node, record, display_time_ms)


func _apply_actor_animation(node: Node3D, record: Dictionary, display_time_ms: float) -> void:
	if str(record.get("kind")) != "actor":
		return
	var player := node.get_meta("animationPlayer", null) as AnimationPlayer
	if player == null:
		var players := node.find_children("*", "AnimationPlayer", true, false)
		if players.is_empty():
			return
		player = players[0] as AnimationPlayer
		node.set_meta("animationPlayer", player)
	var semantic := str(record.get("animation"))
	var clip := "idle"
	if semantic.contains("walk"):
		clip = "walk"
	elif semantic.contains("water") or semantic.contains("plant") or semantic.contains("harvest") or semantic.contains("tend") or semantic.contains("uproot"):
		clip = "water"
	if not player.has_animation(clip):
		return
	if str(node.get_meta("activeClip", "")) != clip:
		node.set_meta("activeClip", clip)
		player.play(clip)
		player.pause()
	var animation := player.get_animation(clip)
	var elapsed_seconds: float = maxf(0.0, display_time_ms - float(node.get_meta("stateStartedAtMs", display_time_ms))) / 1000.0
	var animation_length: float = maxf(0.001, float(animation.length))
	var clip_time: float = 0.0 if reduced_motion else fmod(elapsed_seconds, animation_length)
	player.seek(clip_time, true)


func _apply_record_opacity(node: Node3D, opacity: float) -> void:
	if node.has_meta("opacity") and is_equal_approx(float(node.get_meta("opacity")), opacity):
		return
	node.set_meta("opacity", opacity)
	var geometries: Array = node.get_meta("geometryNodes", [])
	for geometry_value in geometries:
		var geometry := geometry_value as GeometryInstance3D
		if geometry != null:
			geometry.transparency = 1.0 - opacity


func _apply_record_palette(node: Node3D, record: Dictionary) -> void:
	if str(record.get("kind")) != "actor":
		return
	var palette_token := str(record.get("paletteSwap"))
	if node.has_meta("paletteToken") and str(node.get_meta("paletteToken")) == palette_token:
		return
	var overlay: StandardMaterial3D = null
	if not palette_token.is_empty():
		var palette_color := Color("#84e8b7")
		if palette_token.ends_with("2"):
			palette_color = Color("#9ce7ff")
		elif palette_token.ends_with("3"):
			palette_color = Color("#ffd569")
		elif palette_token.ends_with("4"):
			palette_color = Color("#d7a8ff")
		overlay = StandardMaterial3D.new()
		overlay.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		overlay.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		overlay.albedo_color = Color(palette_color.r, palette_color.g, palette_color.b, 0.14)
	var geometries: Array = node.get_meta("geometryNodes", [])
	for geometry_value in geometries:
		var geometry := geometry_value as GeometryInstance3D
		if geometry != null:
			geometry.material_overlay = overlay
	node.set_meta("paletteToken", palette_token)


func _apply_targeting(targeting: Dictionary, display_time_ms: float) -> void:
	var focus: Variant = targeting.get("focus")
	if focus is Dictionary:
		var target: Dictionary = focus.get("target")
		focus_marker.position = _marker_position(target, 0.045)
		var verb := str(focus.get("verb"))
		var reachable := bool(focus.get("reachable"))
		_set_marker_color(focus_marker, _focus_color(verb, reachable))
		var progress := float(focus.get("channelProgress"))
		var pulse := 1.0 + progress * 0.12
		if not reduced_motion:
			pulse += sin(display_time_ms / 160.0) * 0.025
		focus_marker.scale = Vector3(pulse, 1.0, pulse)
		focus_marker.visible = true
	else:
		focus_marker.visible = false

	var hover: Variant = immediate_hover_tile if has_immediate_hover else targeting.get("hoverTile")
	if hover is Dictionary:
		hover_marker.position = _marker_position(hover, 0.035)
		hover_marker.scale = Vector3.ONE
		hover_marker.visible = not _same_target(focus, hover)
	else:
		hover_marker.visible = false

	var urgent: Array = targeting.get("urgentTargets")
	while urgent_markers.size() < urgent.size():
		var marker := _make_ring_marker(Color("#ff6f76cc"), 0.37, 0.04)
		marker.name = "UrgentTarget%d" % urgent_markers.size()
		marker_root.add_child(marker)
		urgent_markers.append(marker)
	for index in range(urgent_markers.size()):
		var marker := urgent_markers[index]
		if index >= urgent.size():
			marker.visible = false
			continue
		var target: Dictionary = urgent[index]
		marker.position = _marker_position(target, 0.055)
		var urgent_scale := 1.0 if reduced_motion else 1.0 + sin(display_time_ms / 130.0 + index) * 0.08
		marker.scale = Vector3(urgent_scale, 1.0, urgent_scale)
		marker.visible = true


func _queue_events(events: Array, sample_time_ms: float) -> void:
	accepted_event_count += events.size()
	for event_value in events:
		pending_events.append({
			"sampleTimeMs": sample_time_ms,
			"event": event_value.duplicate(true)
		})


func _process_pending_events(display_time_ms: float) -> void:
	while not pending_events.is_empty() and float(pending_events[0].get("sampleTimeMs")) <= display_time_ms:
		var entry: Dictionary = pending_events.pop_front()
		applied_event_count += 1
		_process_event(entry.get("event"), display_time_ms)


func _process_event(event: Dictionary, display_time_ms: float) -> void:
	var tile: Variant = event.get("tile")
	if not tile is Dictionary:
		return
	var kind := str(event.get("kind"))
	var detail := str(event.get("detail", ""))
	if kind != "action_completed" and kind != "plant_harvested" and kind != "plant_state_changed" and kind != "command_rejected":
		return
	var color := Color("#9ce7ff")
	if detail.contains("harvest") or kind == "plant_harvested":
		color = Color("#ffd569")
	elif detail.contains("tend"):
		color = Color("#b8ff8a")
	elif detail.contains("plant"):
		color = Color("#84e8b7")
	elif kind == "command_rejected" or detail.contains("failed"):
		color = Color("#ff6f76")
	_spawn_event_effect(tile, color, display_time_ms)


func _spawn_event_effect(tile: Dictionary, color: Color, display_time_ms: float) -> void:
	var effect: Node3D
	if active_effects.size() >= MAX_EFFECT_POOL:
		effect = active_effects.pop_front()
	elif effect_pool.is_empty():
		effect = _make_ring_marker(color, 0.24, 0.045)
		effect.name = "AuthorityEventPulse"
		effect_root.add_child(effect)
	else:
		effect = effect_pool.pop_back()
		_set_marker_color(effect, color)
	effect.set_meta("startedAtMs", display_time_ms)
	effect.set_meta("durationMs", 620.0)
	effect.set_meta("basePosition", _marker_position(tile, 0.11))
	effect.position = effect.get_meta("basePosition")
	effect.scale = Vector3(0.55, 1.0, 0.55)
	effect.visible = true
	active_effects.append(effect)


func _update_effects(display_time_ms: float) -> void:
	var index := active_effects.size() - 1
	while index >= 0:
		var effect := active_effects[index]
		var duration := float(effect.get_meta("durationMs", 620.0))
		var progress := (display_time_ms - float(effect.get_meta("startedAtMs", display_time_ms))) / duration
		if progress >= 1.0:
			active_effects.remove_at(index)
			effect.visible = false
			if effect_pool.size() < MAX_EFFECT_POOL:
				effect_pool.append(effect)
			else:
				effect.queue_free()
		else:
			var base_position: Vector3 = effect.get_meta("basePosition", Vector3.ZERO)
			effect.position = base_position + Vector3(0.0, progress * 0.18, 0.0)
			var scale_value := 0.55 + progress * 0.95
			effect.scale = Vector3(scale_value, 1.0, scale_value)
			_set_marker_alpha(effect, 1.0 - progress)
		index -= 1


func _acquire_record_node(resource_id: String) -> Node3D:
	if not node_pools.has(resource_id):
		node_pools[resource_id] = []
	var pool: Array = node_pools[resource_id]
	var node: Node3D
	if pool.is_empty():
		if RESOURCE_SCENES.has(resource_id):
			var scene: PackedScene = RESOURCE_SCENES[resource_id]
			node = scene.instantiate() as Node3D
		else:
			node = _create_procedural_record(resource_id)
		if node == null:
			return null
		node.set_meta("resourceId", resource_id)
		_configure_geometry(node, resource_id)
		record_root.add_child(node)
	else:
		node = pool.pop_back()
	node.visible = false
	return node


func _detach_record_node(identifier: String) -> void:
	var node: Node3D = presentation_nodes.get(identifier)
	if node == null:
		return
	presentation_nodes.erase(identifier)
	_release_visibility_count(node)
	_release_record_node(node)


func _remove_presented_record(identifier: String) -> void:
	_detach_record_node(identifier)
	display_records.erase(identifier)
	display_sample_times.erase(identifier)
	if animated_record_set.has(identifier):
		animated_record_set.erase(identifier)
		animated_record_ids.erase(identifier)


func _release_record_node(node: Node3D) -> void:
	var resource_id := str(node.get_meta("resourceId", ""))
	node.visible = false
	node.position = Vector3.ZERO
	node.rotation = Vector3.ZERO
	node.scale = Vector3.ONE
	var player := node.get_meta("animationPlayer", null) as AnimationPlayer
	if player != null:
		player.stop()
	for metadata in [
		"stateToken", "stateStartedAtMs", "frameId", "animation", "facing", "layer", "footprint",
		"activeClip", "basePosition", "paletteToken", "opacity", "visibilityCounted", "countedVisible"
	]:
		node.remove_meta(metadata)
	if resource_id.is_empty():
		node.queue_free()
		return
	if not node_pools.has(resource_id):
		node_pools[resource_id] = []
	var pool: Array = node_pools[resource_id]
	if pool.size() < MAX_POOL_PER_RESOURCE:
		pool.append(node)
	else:
		node.queue_free()


func _create_procedural_record(resource_id: String) -> Node3D:
	var root := Node3D.new()
	var visual := MeshInstance3D.new()
	visual.name = "Visual"
	var material_color := Color("#ecfff4")
	match resource_id:
		"procedural_warning":
			var warning_mesh := SphereMesh.new()
			warning_mesh.radius = 0.18
			warning_mesh.height = 0.36
			visual.mesh = warning_mesh
			visual.scale = Vector3(1.0, 1.4, 1.0)
			material_color = Color("#ff6f76")
		"procedural_vfx":
			var vfx_mesh := TorusMesh.new()
			vfx_mesh.inner_radius = 0.16
			vfx_mesh.outer_radius = 0.27
			visual.mesh = vfx_mesh
			material_color = Color("#9ce7ff")
		"procedural_pickup":
			var pickup_mesh := SphereMesh.new()
			pickup_mesh.radius = 0.16
			pickup_mesh.height = 0.32
			visual.mesh = pickup_mesh
			material_color = Color("#ffd569")
		_:
			var indicator_mesh := TorusMesh.new()
			indicator_mesh.inner_radius = 0.12
			indicator_mesh.outer_radius = 0.22
			visual.mesh = indicator_mesh
			material_color = Color("#b8ff8a")
	visual.material_override = _marker_material(material_color)
	visual.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(visual)
	return root


func _configure_geometry(node: Node3D, resource_id: String) -> void:
	var casts_shadow := resource_id != "tile_meadow_ground_1" and resource_id != "tile_uni_tilled_dry" and not PROCEDURAL_RESOURCES.has(resource_id)
	var geometries: Array[GeometryInstance3D] = []
	for child in node.find_children("*", "GeometryInstance3D", true, false):
		var geometry := child as GeometryInstance3D
		geometry.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if casts_shadow else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		geometries.append(geometry)
	node.set_meta("geometryNodes", geometries)


func _update_node_visibility(node: Node3D, record: Dictionary, opacity: float) -> void:
	var base_position: Vector3 = node.get_meta("basePosition", Vector3.ZERO)
	var next_visible := bool(record.get("visible")) and opacity > 0.0 and _inside_cull_margin(base_position)
	if not node.has_meta("visibilityCounted"):
		node.set_meta("visibilityCounted", true)
		node.set_meta("countedVisible", next_visible)
		if next_visible:
			visible_record_count += 1
		else:
			culled_record_count += 1
	elif bool(node.get_meta("countedVisible")) != next_visible:
		if next_visible:
			visible_record_count += 1
			culled_record_count = maxi(0, culled_record_count - 1)
		else:
			visible_record_count = maxi(0, visible_record_count - 1)
			culled_record_count += 1
		node.set_meta("countedVisible", next_visible)
	node.visible = next_visible


func _release_visibility_count(node: Node3D) -> void:
	if not node.has_meta("visibilityCounted"):
		return
	if bool(node.get_meta("countedVisible")):
		visible_record_count = maxi(0, visible_record_count - 1)
	else:
		culled_record_count = maxi(0, culled_record_count - 1)
	node.remove_meta("visibilityCounted")
	node.remove_meta("countedVisible")


func _maybe_refresh_culling(force: bool) -> void:
	if not force:
		var camera_moved := camera_focus.distance_to(last_cull_camera_focus) >= CULL_CAMERA_STEP_METERS
		var camera_resized := absf(camera.size - last_cull_camera_size) >= CULL_SIZE_STEP_METERS
		if not camera_moved and not camera_resized and viewport_css == last_cull_viewport:
			return
	for identifier_value in display_records.keys():
		var identifier := str(identifier_value)
		var node: Node3D = presentation_nodes.get(identifier)
		if node != null:
			_update_node_visibility(node, display_records[identifier], float(node.get_meta("opacity", 1.0)))
	last_cull_camera_focus = camera_focus
	last_cull_camera_size = camera.size
	last_cull_viewport = viewport_css


func _make_ring_marker(color: Color, outer_radius: float, thickness: float) -> Node3D:
	var root := Node3D.new()
	var visual := MeshInstance3D.new()
	visual.name = "Ring"
	var mesh := TorusMesh.new()
	mesh.outer_radius = outer_radius
	mesh.inner_radius = maxf(0.01, outer_radius - thickness)
	visual.mesh = mesh
	visual.material_override = _marker_material(color)
	visual.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(visual)
	return root


func _marker_material(color: Color) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	material.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	material.albedo_color = color
	material.emission_enabled = true
	material.emission = Color(color.r, color.g, color.b, 1.0)
	material.emission_energy_multiplier = 1.35
	return material


func _set_marker_color(marker: Node3D, color: Color) -> void:
	var visual := marker.get_child(0) as MeshInstance3D
	if visual == null:
		return
	var material := visual.material_override as StandardMaterial3D
	if material == null:
		return
	material.albedo_color = color
	material.emission = Color(color.r, color.g, color.b, 1.0)


func _set_marker_alpha(marker: Node3D, alpha: float) -> void:
	var visual := marker.get_child(0) as MeshInstance3D
	if visual == null:
		return
	var material := visual.material_override as StandardMaterial3D
	if material == null:
		return
	var color := material.albedo_color
	material.albedo_color = Color(color.r, color.g, color.b, clampf(alpha, 0.0, 1.0))


func _focus_color(verb: String, reachable: bool) -> Color:
	if not reachable:
		return Color("#ff6f76aa")
	match verb:
		"plant": return Color("#84e8b7")
		"water", "refill": return Color("#77d9ff")
		"tend", "clean_rot", "uproot": return Color("#b8ff8a")
		"harvest": return Color("#ffd569")
		_: return Color("#ecfff4")


func _marker_position(value: Dictionary, offset: float) -> Vector3:
	return Vector3(float(value.get("x")), float(value.get("elevation", 0.0)) * ELEVATION_WORLD_SCALE + offset, float(value.get("y")))


func _same_target(focus: Variant, hover: Dictionary) -> bool:
	if not focus is Dictionary:
		return false
	var target: Variant = focus.get("target")
	return target is Dictionary and float(target.get("x")) == float(hover.get("x")) and float(target.get("y")) == float(hover.get("y"))


func _inside_cull_margin(position: Vector3) -> bool:
	var delta := position - camera_focus
	var projected_x := (delta.x - delta.z) * SQRT_HALF
	var projected_y := (delta.x + delta.z) * ISO_GROUND_VERTICAL - delta.y * ISO_ELEVATION_VERTICAL
	var half_height: float = camera.size * 0.5 + CULL_MARGIN_METERS
	var viewport_aspect: float = maxf(1.0, viewport_css.x / maxf(1.0, viewport_css.y))
	var half_width: float = half_height * viewport_aspect + CULL_MARGIN_METERS
	return absf(projected_x) <= half_width and absf(projected_y) <= half_height


func _facing_yaw(facing: String) -> float:
	match facing:
		"se": return PI * 0.5
		"sw": return 0.0
		"ne": return PI
		"nw": return -PI * 0.5
		_: return 0.0


func _pooled_record_count() -> int:
	var count := 0
	for pool_value in node_pools.values():
		var pool: Array = pool_value
		count += pool.size()
	return count


func _clear_presentation() -> void:
	for identifier_value in presentation_nodes.keys():
		_detach_record_node(str(identifier_value))
	presentation_nodes.clear()
	display_records.clear()
	display_sample_times.clear()
	record_timelines.clear()
	dirty_timeline_ids.clear()
	dirty_timeline_set.clear()
	animated_record_ids.clear()
	animated_record_set.clear()
	visible_record_count = 0
	culled_record_count = 0
	for effect in active_effects:
		effect.visible = false
		if effect_pool.size() < MAX_EFFECT_POOL:
			effect_pool.append(effect)
		else:
			effect.queue_free()
	active_effects.clear()
	focus_marker.visible = false
	hover_marker.visible = false
	for marker in urgent_markers:
		marker.visible = false


func _request_resync(received_sequence: int, reason: String) -> void:
	rejected_messages += 1
	awaiting_resync = true
	if resync_request_sent or destroyed or fatal_incompatibility:
		return
	resync_request_sent = true
	_emit({
		"kind": "resync_request",
		"protocolVersion": BRIDGE_VERSION,
		"expectedSequence": last_bridge_sequence + 1,
		"receivedSequence": received_sequence,
		"runId": active_run_id.left(MAX_RUN_ID_LENGTH),
		"lastAuthorityTick": last_authority_tick,
		"lastEventSequence": last_event_sequence,
		"reason": reason.left(MAX_IDENTIFIER_LENGTH)
	})


func _emit_metrics() -> void:
	_emit({
		"kind": "metrics",
		"protocolVersion": BRIDGE_VERSION,
		"parseApplyMs": parse_apply_ms,
		"visibleRecords": visible_record_count,
		"culledRecords": culled_record_count,
		"pooledRecords": _pooled_record_count(),
		"activeEffects": active_effects.size(),
		"rejectedMessages": rejected_messages,
		"renderFrameCount": render_frame_count,
		"acceptedAuthorityMessages": accepted_authority_messages,
		"lastAuthorityTick": last_authority_tick,
		"lastEventSequence": last_event_sequence,
		"acceptedEventCount": accepted_event_count,
		"appliedEventCount": applied_event_count,
		"lastRenderBeforeAuthorityTick": last_render_before_authority_tick,
		"lastRenderAfterAuthorityTick": last_render_after_authority_tick,
		"lastRenderSampleTimeMs": last_render_sample_time_ms,
		"lastRenderFrameTimeMs": last_render_frame_time_ms,
		"discreteStateApplyCount": discrete_state_apply_count,
		"lastDiscreteStateSampleTimeMs": last_discrete_state_sample_time_ms,
		"discreteStateEarlyApplies": discrete_state_early_applies
	})


func _finite_number(value: Variant) -> bool:
	return (typeof(value) == TYPE_INT or typeof(value) == TYPE_FLOAT) and is_finite(float(value))


func _safe_integer(value: Variant, minimum: float, maximum: float) -> bool:
	return _finite_number(value) and float(value) >= minimum and float(value) <= maximum and floor(float(value)) == float(value)


func _bounded_number(value: Variant, minimum: float, maximum: float) -> bool:
	return _finite_number(value) and float(value) >= minimum and float(value) <= maximum


func _reject_fatal(code: String, message: String) -> void:
	if fatal_incompatibility:
		return
	rejected_messages += 1
	fatal_incompatibility = true
	suspended = true
	if presentation_root != null:
		presentation_root.visible = false
	_emit_error(code, message.left(MAX_ERROR_MESSAGE_LENGTH), true)


func _emit_error(code: String, message: String, fatal: bool) -> void:
	if code == last_error_code:
		return
	last_error_code = code
	_emit({
		"kind": "error",
		"protocolVersion": BRIDGE_VERSION,
		"code": code.left(MAX_IDENTIFIER_LENGTH),
		"message": message.left(MAX_ERROR_MESSAGE_LENGTH),
		"fatal": fatal
	})


func _emit(message: Dictionary) -> void:
	if bridge == null:
		return
	var encoded := JSON.stringify(message)
	if encoded.to_utf8_buffer().size() <= MAX_CONTROL_BYTES:
		bridge.emit(encoded)
