"""Deterministic Plantboy proof-pack authoring and GLB export.

Run with the pinned Blender binary:
  Blender --background --factory-startup --python art/3d/tools/export_glb.py -- --all

The script intentionally creates simple editable maquettes instead of attempting to
reconstruct generated reference imagery.  Its output is a core-profile GLB proof
pack, with source-only concept/model-sheet images in the REFERENCE collection.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import sys
from pathlib import Path

import bpy
from mathutils import Vector


REPO = Path(__file__).resolve().parents[3]
ART3D = REPO / "art" / "3d"
CONFIG_PATH = ART3D / "tools" / "proof_assets.json"
COPYRIGHT = "Copyright 2026 Plantboy contributors. Project-original proof asset."
PALETTE = {
    "leaf_dark": (0.118, 0.290, 0.180, 1.0),
    "leaf": (0.180, 0.490, 0.275, 1.0),
    "leaf_light": (0.300, 0.680, 0.410, 1.0),
    "soil": (0.240, 0.170, 0.140, 1.0),
    "soil_light": (0.420, 0.260, 0.170, 1.0),
    "cream": (0.870, 0.720, 0.470, 1.0),
    "petal": (0.720, 0.230, 0.370, 1.0),
    "copper": (0.700, 0.340, 0.130, 1.0),
    "water": (0.140, 0.500, 0.760, 1.0),
    "stone": (0.330, 0.390, 0.470, 1.0),
    "rot": (0.300, 0.200, 0.360, 1.0),
    "husk": (0.290, 0.250, 0.300, 1.0),
    "black": (0.055, 0.040, 0.065, 1.0),
    "skin": (0.910, 0.620, 0.430, 1.0),
    "wood": (0.420, 0.250, 0.140, 1.0),
}
BUDGETS = {
    "hero_player_actor": {"triangles": 2500, "materials": 2, "joints": 32},
    "plant": {"triangles": 400, "materials": 1, "joints": 0},
    "ground_tile": {"triangles": 64, "materials": 1, "joints": 0},
    "regular_structure": {"triangles": 1000, "materials": 2, "joints": 0},
}


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def load_config() -> dict:
    return json.loads(CONFIG_PATH.read_text())


def get_requested_ids() -> list[str]:
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if not args or args == ["--all"]:
        return []
    if args[:1] == ["--asset"] and len(args) == 2:
        return [args[1]]
    raise RuntimeError("Use --all or --asset <asset_id>.")


def reset_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for collection in list(bpy.data.collections):
        bpy.data.collections.remove(collection)
    # Animation source frames are authored at 60 fps, so their GLB sampler
    # times remain the durations declared in proof_assets.json.
    bpy.context.scene.render.fps = 60
    bpy.context.scene.render.fps_base = 1.0


def make_collection(name: str) -> bpy.types.Collection:
    collection = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(collection)
    return collection


def move_to_collection(obj: bpy.types.Object, collection: bpy.types.Collection) -> None:
    for current in list(obj.users_collection):
        current.objects.unlink(obj)
    collection.objects.link(obj)


def vertex_material(name: str, roughness: float = 0.8) -> bpy.types.Material:
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    material.diffuse_color = (1.0, 1.0, 1.0, 1.0)
    material.use_backface_culling = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    bsdf = next(node for node in nodes if node.type == "BSDF_PRINCIPLED")
    output = next(node for node in nodes if node.type == "OUTPUT_MATERIAL")
    color = nodes.new("ShaderNodeVertexColor")
    color.layer_name = "COLOR_0"
    links.new(color.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = 0.0
    links.new(bsdf.outputs["BSDF"], output.inputs["Surface"])
    return material


def tint(obj: bpy.types.Object, material: bpy.types.Material, color: tuple[float, float, float, float]) -> None:
    if not obj.data.materials:
        obj.data.materials.append(material)
    else:
        obj.data.materials[0] = material
    attributes = obj.data.color_attributes
    attribute = attributes.get("COLOR_0")
    if attribute is None:
        attribute = attributes.new("COLOR_0", type="BYTE_COLOR", domain="CORNER")
    for item in attribute.data:
        item.color = color


def export_mesh(
    obj: bpy.types.Object,
    asset_id: str,
    part: str,
    root: bpy.types.Object,
    collection: bpy.types.Collection,
    material: bpy.types.Material,
    color: tuple[float, float, float, float],
) -> bpy.types.Object:
    name = f"GEO_{asset_id}_lod0_{part}"
    obj.name = name
    obj.data.name = name
    obj.parent = root
    move_to_collection(obj, collection)
    tint(obj, material, color)
    return obj


def add_cube(
    asset_id: str,
    part: str,
    root: bpy.types.Object,
    collection: bpy.types.Collection,
    material: bpy.types.Material,
    color: tuple[float, float, float, float],
    location: tuple[float, float, float],
    half_extents: tuple[float, float, float],
    rotation: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(location=location, rotation=rotation)
    obj = bpy.context.object
    obj.scale = half_extents
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return export_mesh(obj, asset_id, part, root, collection, material, color)


def add_cylinder(
    asset_id: str,
    part: str,
    root: bpy.types.Object,
    collection: bpy.types.Collection,
    material: bpy.types.Material,
    color: tuple[float, float, float, float],
    location: tuple[float, float, float],
    radius: float,
    depth: float,
    rotation: tuple[float, float, float] = (0.0, 0.0, 0.0),
    vertices: int = 8,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=location, rotation=rotation)
    return export_mesh(bpy.context.object, asset_id, part, root, collection, material, color)


def add_sphere(
    asset_id: str,
    part: str,
    root: bpy.types.Object,
    collection: bpy.types.Collection,
    material: bpy.types.Material,
    color: tuple[float, float, float, float],
    location: tuple[float, float, float],
    scale: tuple[float, float, float],
    rotation: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=5, location=location, rotation=rotation)
    obj = bpy.context.object
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return export_mesh(obj, asset_id, part, root, collection, material, color)


def add_socket(
    root: bpy.types.Object,
    export_collection: bpy.types.Collection,
    sockets_collection: bpy.types.Collection,
    name: str,
    purpose: str,
    location: tuple[float, float, float],
    armature: bpy.types.Object | None = None,
    bone: str | None = None,
) -> bpy.types.Object:
    socket = bpy.data.objects.new(name, None)
    socket.empty_display_type = "PLAIN_AXES"
    socket.empty_display_size = 0.04
    socket["purpose"] = purpose
    if armature is not None and bone is not None:
        socket["parent"] = bone
        socket.parent = armature
        socket.parent_type = "BONE"
        socket.parent_bone = bone
        socket.location = location
    else:
        socket["parent"] = root.name
        socket.parent = root
        socket.location = location
    export_collection.objects.link(socket)
    sockets_collection.objects.link(socket)
    return socket


def create_armature(root: bpy.types.Object, export_collection: bpy.types.Collection, asset_id: str) -> bpy.types.Object:
    bpy.ops.object.armature_add(enter_editmode=True, location=(0.0, 0.0, 0.0))
    armature = bpy.context.object
    armature.name = f"ARM_{asset_id}"
    armature.data.name = f"ARM_{asset_id}"
    first = armature.data.edit_bones[0]
    first.name = "JNT_root"
    first.head = (0.0, 0.0, 0.0)
    first.tail = (0.0, 0.0, 0.35)
    spine = armature.data.edit_bones.new("JNT_spine")
    spine.head = (0.0, 0.0, 0.35)
    spine.tail = (0.0, 0.0, 0.68)
    spine.parent = first
    head = armature.data.edit_bones.new("JNT_head")
    head.head = (0.0, 0.0, 0.68)
    head.tail = (0.0, 0.0, 1.06)
    head.parent = spine
    hand_r = armature.data.edit_bones.new("JNT_hand_r")
    hand_r.head = (0.18, 0.0, 0.60)
    hand_r.tail = (0.35, 0.0, 0.55)
    hand_r.parent = spine
    bpy.ops.object.mode_set(mode="OBJECT")
    armature.parent = root
    move_to_collection(armature, export_collection)
    return armature


def skin(obj: bpy.types.Object, armature: bpy.types.Object, bone_name: str) -> None:
    # The proof maquette uses rigid bone-parented parts, not a weighted skin.  It
    # keeps the animation authoring rig visible in neutral GLB viewers while
    # avoiding a non-root skinned-mesh validator warning for this one-root file.
    world = obj.matrix_world.copy()
    obj.parent = armature
    obj.parent_type = "BONE"
    obj.parent_bone = bone_name
    obj.matrix_parent_inverse = (armature.matrix_world @ armature.pose.bones[bone_name].matrix).inverted()
    obj.matrix_world = world


def add_action(
    armature: bpy.types.Object,
    name: str,
    duration: float,
    target_bone: str,
    minimum: float,
    maximum: float,
) -> None:
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    armature.animation_data_create()
    armature.animation_data.action = action
    pose_bone = armature.pose.bones[target_bone]
    pose_bone.rotation_mode = "XYZ"
    end = int(round(duration * 60.0))
    for frame, angle in ((0, minimum), (max(1, end // 2), maximum), (end, minimum)):
        pose_bone.rotation_euler = (angle, 0.0, 0.0)
        pose_bone.keyframe_insert(data_path="rotation_euler", frame=frame, group=target_bone)


def add_reference_images(asset_id: str, collection: bpy.types.Collection) -> None:
    concept_dir = ART3D / "concepts" / asset_id
    for stem, display in (("concept_v001.png", "REF_concept_v001"), ("orthographic_v001.png", "REF_orthographic_v001")):
        image_path = concept_dir / stem
        if not image_path.exists():
            raise RuntimeError(f"Missing committed modeling reference: {image_path}")
        image = bpy.data.images.load(str(image_path), check_existing=False)
        # Keep source-only reference planes portable when the repository moves.
        source_dir = ART3D / "source" / asset_id
        image.filepath = "//" + Path(os.path.relpath(image_path, source_dir)).as_posix()
        ref = bpy.data.objects.new(display, None)
        ref.empty_display_type = "IMAGE"
        ref.empty_display_size = 1.0
        ref.data = image
        ref.hide_render = True
        ref.hide_viewport = True
        collection.objects.link(ref)


def build_plantboy(asset: dict, root: bpy.types.Object, collections: dict[str, bpy.types.Collection], materials: dict[str, bpy.types.Material]) -> None:
    asset_id = asset["assetId"]
    body = materials["body"]
    outfit = materials["outfit"]
    armature = create_armature(root, collections["EXPORT"], asset_id)
    pieces: list[tuple[bpy.types.Object, str]] = []
    pieces.append((add_cube(asset_id, "boot_l", root, collections["EXPORT"], body, PALETTE["wood"], (-0.13, 0.0, 0.075), (0.10, 0.13, 0.075)), "JNT_root"))
    pieces.append((add_cube(asset_id, "boot_r", root, collections["EXPORT"], body, PALETTE["wood"], (0.13, 0.0, 0.075), (0.10, 0.13, 0.075)), "JNT_root"))
    pieces.append((add_cylinder(asset_id, "leg_l", root, collections["EXPORT"], outfit, PALETTE["leaf_dark"], (-0.12, 0.0, 0.20), 0.075, 0.19), "JNT_root"))
    pieces.append((add_cylinder(asset_id, "leg_r", root, collections["EXPORT"], outfit, PALETTE["leaf_dark"], (0.12, 0.0, 0.20), 0.075, 0.19), "JNT_root"))
    pieces.append((add_cube(asset_id, "outfit", root, collections["EXPORT"], outfit, PALETTE["leaf"], (0.0, 0.0, 0.48), (0.22, 0.14, 0.20)), "JNT_spine"))
    pieces.append((add_sphere(asset_id, "head", root, collections["EXPORT"], body, PALETTE["skin"], (0.0, -0.01, 0.77), (0.25, 0.22, 0.25)), "JNT_head"))
    pieces.append((add_cylinder(asset_id, "hat_brim", root, collections["EXPORT"], body, PALETTE["cream"], (0.0, 0.0, 0.99), 0.33, 0.05), "JNT_head"))
    pieces.append((add_sphere(asset_id, "hat_crown", root, collections["EXPORT"], body, PALETTE["cream"], (0.0, 0.0, 1.075), (0.22, 0.20, 0.11)), "JNT_head"))
    pieces.append((add_sphere(asset_id, "hat_leaf", root, collections["EXPORT"], outfit, PALETTE["leaf_light"], (0.0, -0.01, 1.22), (0.12, 0.055, 0.10), (math.radians(-12.0), 0.0, 0.0)), "JNT_head"))
    pieces.append((add_sphere(asset_id, "eye_l", root, collections["EXPORT"], body, PALETTE["black"], (-0.08, -0.215, 0.78), (0.025, 0.018, 0.04)), "JNT_head"))
    pieces.append((add_sphere(asset_id, "eye_r", root, collections["EXPORT"], body, PALETTE["black"], (0.08, -0.215, 0.78), (0.025, 0.018, 0.04)), "JNT_head"))
    pieces.append((add_cylinder(asset_id, "watering_can", root, collections["EXPORT"], body, PALETTE["copper"], (0.34, -0.04, 0.43), 0.12, 0.21, (math.radians(90.0), 0.0, 0.0)), "JNT_hand_r"))
    pieces.append((add_cylinder(asset_id, "watering_spout", root, collections["EXPORT"], body, PALETTE["copper"], (0.34, -0.18, 0.49), 0.045, 0.20, (math.radians(64.0), 0.0, 0.0)), "JNT_hand_r"))
    for obj, bone in pieces:
        skin(obj, armature, bone)
    add_socket(root, collections["EXPORT"], collections["SOCKETS"], "SOCKET_grip", "watering-can grip", (0.0, 0.0, 0.0), armature, "JNT_hand_r")
    add_socket(root, collections["EXPORT"], collections["SOCKETS"], "SOCKET_water", "watering-can spout origin", (0.0, -0.15, 0.06), armature, "JNT_hand_r")
    add_socket(root, collections["EXPORT"], collections["SOCKETS"], "SOCKET_ground_contact", "feet contact", (0.0, 0.0, 0.0))
    add_action(armature, "idle", 0.5, "JNT_head", -0.025, 0.025)
    add_action(armature, "walk", 0.6, "JNT_spine", -0.12, 0.12)
    add_action(armature, "water", 0.333333, "JNT_hand_r", -0.16, 0.32)


def build_sproutling(asset: dict, root: bpy.types.Object, collections: dict[str, bpy.types.Collection], materials: dict[str, bpy.types.Material]) -> None:
    asset_id = asset["assetId"]
    material = materials["body"]
    state = asset["geometry"]
    if state == "sproutling_s1":
        body_color, body_loc, body_scale = PALETTE["leaf_light"], (0.0, 0.0, 0.245), (0.225, 0.205, 0.235)
        soil_radius, leaf_z, leaf_scale = 0.245, 0.46, (0.12, 0.055, 0.07)
        leaf_angles = (-28.0, 28.0)
        face = True
    elif state == "sproutling_s4":
        body_color, body_loc, body_scale = PALETTE["leaf"], (0.0, 0.0, 0.37), (0.34, 0.29, 0.36)
        soil_radius, leaf_z, leaf_scale = 0.36, 0.80, (0.21, 0.08, 0.12)
        leaf_angles = (-30.0, 30.0)
        face = True
    elif state == "sproutling_wilt":
        body_color, body_loc, body_scale = (0.37, 0.46, 0.29, 1.0), (0.0, 0.0, 0.30), (0.33, 0.28, 0.29)
        soil_radius, leaf_z, leaf_scale = 0.36, 0.53, (0.17, 0.07, 0.19)
        leaf_angles = (-68.0, 68.0)
        face = True
    else:
        body_color, body_loc, body_scale = PALETTE["husk"], (0.0, 0.0, 0.29), (0.30, 0.25, 0.28)
        soil_radius, leaf_z, leaf_scale = 0.35, 0.54, (0.13, 0.06, 0.22)
        leaf_angles = (-72.0, 72.0)
        face = False
    add_cylinder(asset_id, "soil", root, collections["EXPORT"], material, PALETTE["soil"], (0.0, 0.0, 0.03), soil_radius, 0.06)
    add_sphere(asset_id, "body", root, collections["EXPORT"], material, body_color, body_loc, body_scale)
    add_sphere(asset_id, "leaf_l", root, collections["EXPORT"], material, body_color, (-leaf_scale[0] * 0.72, 0.0, leaf_z), leaf_scale, (0.0, math.radians(leaf_angles[0]), math.radians(-20.0)))
    add_sphere(asset_id, "leaf_r", root, collections["EXPORT"], material, body_color, (leaf_scale[0] * 0.72, 0.0, leaf_z), leaf_scale, (0.0, math.radians(leaf_angles[1]), math.radians(20.0)))
    if face:
        eye_height = body_loc[2] + (0.01 if state == "sproutling_wilt" else 0.02)
        add_sphere(asset_id, "eye_l", root, collections["EXPORT"], material, PALETTE["black"], (-0.09, -body_scale[1] * 0.93, eye_height), (0.027, 0.016, 0.038))
        add_sphere(asset_id, "eye_r", root, collections["EXPORT"], material, PALETTE["black"], (0.09, -body_scale[1] * 0.93, eye_height), (0.027, 0.016, 0.038))
    for socket in asset["sockets"]:
        if socket["name"] == "SOCKET_vfx_crown":
            location = (0.0, 0.0, 0.93)
        elif socket["name"] == "SOCKET_harvest":
            location = (0.0, -0.18, 0.50)
        else:
            location = (0.0, 0.0, 0.0)
        add_socket(root, collections["EXPORT"], collections["SOCKETS"], socket["name"], socket["purpose"], location)


def build_meadow_tile(asset: dict, root: bpy.types.Object, collections: dict[str, bpy.types.Collection], materials: dict[str, bpy.types.Material]) -> None:
    asset_id = asset["assetId"]
    material = materials["ground"]
    add_cube(asset_id, "turf", root, collections["EXPORT"], material, PALETTE["leaf"], (0.0, 0.0, -0.06), (0.5, 0.5, 0.06))


def build_tilled_tile(asset: dict, root: bpy.types.Object, collections: dict[str, bpy.types.Collection], materials: dict[str, bpy.types.Material]) -> None:
    asset_id = asset["assetId"]
    material = materials["ground"]
    add_cube(asset_id, "soil_base", root, collections["EXPORT"], material, PALETTE["soil"], (0.0, 0.0, -0.06), (0.5, 0.5, 0.04))
    for index, x in enumerate((-0.25, 0.0, 0.25), start=1):
        add_cube(asset_id, f"furrow_{index}", root, collections["EXPORT"], material, PALETTE["soil_light"], (x, 0.0, -0.015), (0.075, 0.5, 0.015))


def build_well(asset: dict, root: bpy.types.Object, collections: dict[str, bpy.types.Collection], materials: dict[str, bpy.types.Material]) -> None:
    asset_id = asset["assetId"]
    stone = materials["stone"]
    wood = materials["wood"]
    for level in range(2):
        for index in range(8):
            angle = index * math.tau / 8.0 + (math.pi / 8.0 if level else 0.0)
            radius = 0.35
            add_cube(
                asset_id,
                f"stone_{level}_{index}",
                root,
                collections["EXPORT"],
                stone,
                PALETTE["stone"],
                (math.cos(angle) * radius, math.sin(angle) * radius, 0.09 + level * 0.12),
                (0.14, 0.09, 0.055),
                (0.0, 0.0, angle),
            )
    add_cylinder(asset_id, "water", root, collections["EXPORT"], wood, PALETTE["water"], (0.0, 0.0, 0.235), 0.25, 0.015)
    add_cube(asset_id, "post_l", root, collections["EXPORT"], wood, PALETTE["wood"], (-0.33, 0.0, 0.66), (0.05, 0.06, 0.42))
    add_cube(asset_id, "post_r", root, collections["EXPORT"], wood, PALETTE["wood"], (0.33, 0.0, 0.66), (0.05, 0.06, 0.42))
    add_cube(asset_id, "roof_main", root, collections["EXPORT"], wood, PALETTE["cream"], (0.0, 0.0, 1.10), (0.48, 0.31, 0.045))
    add_cube(asset_id, "roof_cap", root, collections["EXPORT"], wood, PALETTE["wood"], (0.0, 0.0, 1.18), (0.36, 0.24, 0.04))
    add_cylinder(asset_id, "spindle", root, collections["EXPORT"], wood, PALETTE["wood"], (0.0, 0.0, 0.88), 0.055, 0.68, (0.0, math.radians(90.0), 0.0))
    add_cylinder(asset_id, "crank", root, collections["EXPORT"], wood, PALETTE["copper"], (0.43, 0.0, 0.84), 0.025, 0.18, (0.0, math.radians(90.0), 0.0))
    add_cylinder(asset_id, "bucket", root, collections["EXPORT"], wood, PALETTE["copper"], (0.0, -0.05, 0.49), 0.085, 0.12)
    add_socket(root, collections["EXPORT"], collections["SOCKETS"], "SOCKET_bucket", "bucket attachment", (0.0, -0.05, 0.55))
    add_socket(root, collections["EXPORT"], collections["SOCKETS"], "SOCKET_water_surface", "water surface effect origin", (0.0, 0.0, 0.245))


def source_bounds(objects: list[bpy.types.Object]) -> list[float]:
    points: list[Vector] = []
    for obj in objects:
        if obj.type != "MESH":
            continue
        points.extend(obj.matrix_world @ Vector(corner) for corner in obj.bound_box)
    low = Vector((min(point.x for point in points), min(point.y for point in points), min(point.z for point in points)))
    high = Vector((max(point.x for point in points), max(point.y for point in points), max(point.z for point in points)))
    # Blender X/Y/Z -> glTF X/Y(up)/Z(forward) after the standard +Y-up conversion.
    return [round(high.x - low.x, 6), round(high.z - low.z, 6), round(high.y - low.y, 6)]


def enforce_source_contract(asset: dict, root: bpy.types.Object, export_collection: bpy.types.Collection) -> dict[str, int]:
    """Fail before saving/exporting if authoring data misses the proof contract."""
    meshes = [obj for obj in export_collection.all_objects if obj.type == "MESH"]
    triangles = sum(sum(max(0, len(face.vertices) - 2) for face in obj.data.polygons) for obj in meshes)
    material_names = {slot.material.name for obj in meshes for slot in obj.material_slots if slot.material is not None}
    joints = sum(len(obj.data.bones) for obj in export_collection.all_objects if obj.type == "ARMATURE")
    budget = BUDGETS[asset["budgetClass"]]
    if triangles > budget["triangles"]:
        raise RuntimeError(f"{asset['assetId']} exceeds LOD2 triangle ceiling before export: {triangles} > {budget['triangles']}")
    if len(material_names) > budget["materials"]:
        raise RuntimeError(f"{asset['assetId']} exceeds material ceiling before export: {len(material_names)} > {budget['materials']}")
    if budget["joints"] and joints > budget["joints"]:
        raise RuntimeError(f"{asset['assetId']} exceeds joint ceiling before export: {joints} > {budget['joints']}")
    declared = {entry["name"]: entry for entry in asset["sockets"]}
    exported_sockets = [obj for obj in export_collection.all_objects if obj.type == "EMPTY" and obj != root]
    if {obj.name for obj in exported_sockets} != set(declared):
        raise RuntimeError(f"{asset['assetId']} has undeclared or missing socket empties")
    for socket in exported_sockets:
        entry = declared[socket.name]
        if socket.get("purpose") != entry["purpose"] or socket.get("parent") != entry["parent"]:
            raise RuntimeError(f"{asset['assetId']} socket metadata mismatch: {socket.name}")
    return {"triangles": triangles, "materials": len(material_names), "textures": 0, "joints": joints}


def plantboy_extras(asset: dict, dimensions: list[float]) -> dict:
    return {
        "schemaVersion": 1,
        "assetId": asset["assetId"],
        "assetVersion": "0.1.0",
        "unit": "meter",
        "axes": {"up": "+Y", "forward": "+Z", "handedness": "right"},
        "dimensionsMeters": dimensions,
        "pivot": asset["pivot"],
        "footprint": asset["footprint"],
        "collision": asset["collision"],
        "sockets": asset["sockets"],
        "lod": {"lodExempt": True, "files": [f"{asset['assetId']}_lod0.glb"]},
    }


def export_glb(asset: dict, root: bpy.types.Object, export_collection: bpy.types.Collection, output: Path) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    for obj in export_collection.all_objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = root
    bpy.ops.export_scene.gltf(
        filepath=str(output),
        export_format="GLB",
        use_selection=True,
        export_extras=True,
        export_yup=True,
        export_texcoords=False,
        export_copyright=COPYRIGHT,
        export_animations=True,
        export_force_sampling=True,
        export_animation_mode="ACTIONS",
        export_optimize_animation_size=False,
        export_draco_mesh_compression_enable=False,
    )


def update_sidecar(asset: dict, dimensions: list[float], counts: dict[str, int], blend_path: Path, glb_path: Path) -> None:
    sidecar_path = ART3D / "manifests" / f"{asset['assetId']}.asset.json"
    if not sidecar_path.exists():
        raise RuntimeError(f"Refusing export without required sidecar: {sidecar_path}")
    sidecar = json.loads(sidecar_path.read_text())
    if sidecar.get("assetId") != asset["assetId"]:
        raise RuntimeError(f"Sidecar assetId mismatch in {sidecar_path}")
    sidecar["dimensionsMeters"] = dimensions
    sidecar["lodExempt"] = True
    sidecar["lods"] = [{
        "level": 0,
        "file": f"art/3d/exports/{asset['assetId']}/{asset['assetId']}_lod0.glb",
        "screenHeightCssPx": {"minimum": 0},
        "appliesAt": ["at_least_96", "40_to_95", "below_40"],
        "triangleCount": counts["triangles"],
    }]
    sidecar["measured"] = counts
    sidecar["sha256"]["sourceBlend"] = sha256(blend_path)
    sidecar["sha256"]["lod0Glb"] = sha256(glb_path)
    sidecar_path.write_text(json.dumps(sidecar, indent=2) + "\n")


def make_asset(asset: dict) -> None:
    asset_id = asset["assetId"]
    reset_scene()
    collections = {name: make_collection(name) for name in ("SOURCE", "EXPORT", "COLLISION", "SOCKETS", "REFERENCE")}
    root = bpy.data.objects.new(f"ROOT_{asset_id}", None)
    collections["EXPORT"].objects.link(root)
    materials = {entry["role"]: vertex_material(entry["name"], 0.74 if entry["role"] != "wood" else 0.70) for entry in asset["materials"]}
    if asset["geometry"] == "plantboy":
        build_plantboy(asset, root, collections, materials)
    elif asset["geometry"].startswith("sproutling_"):
        build_sproutling(asset, root, collections, materials)
    elif asset["geometry"] == "meadow_tile":
        build_meadow_tile(asset, root, collections, materials)
    elif asset["geometry"] == "tilled_tile":
        build_tilled_tile(asset, root, collections, materials)
    elif asset["geometry"] == "well":
        build_well(asset, root, collections, materials)
    else:
        raise RuntimeError(f"Unknown geometry recipe: {asset['geometry']}")
    add_reference_images(asset_id, collections["REFERENCE"])
    counts = enforce_source_contract(asset, root, collections["EXPORT"])
    dimensions = source_bounds(list(collections["EXPORT"].all_objects))
    root["plantboy"] = plantboy_extras(asset, dimensions)
    root["source2dAssetIds"] = asset["source2dAssetIds"]
    root["source2dAnimationIds"] = asset["source2dAnimationIds"]
    source_dir = ART3D / "source" / asset_id
    export_dir = ART3D / "exports" / asset_id
    source_dir.mkdir(parents=True, exist_ok=True)
    export_dir.mkdir(parents=True, exist_ok=True)
    blend_path = source_dir / f"{asset_id}.blend"
    glb_path = export_dir / f"{asset_id}_lod0.glb"
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path), check_existing=False)
    export_glb(asset, root, collections["EXPORT"], glb_path)
    update_sidecar(asset, dimensions, counts, blend_path, glb_path)
    log_path = export_dir / f"{asset_id}.export.log"
    log_path.write_text(
        "\n".join([
            f"asset_id={asset_id}",
            "blender=5.2.0 LTS",
            "export_profile=plantboy_gltf_core_v1",
            "format=glTF 2.0 Binary (.glb)",
            "axes=+Y up, +Z forward, right-handed",
            "compression=none",
            "lod_exempt=true",
            f"dimensions_meters={dimensions}",
            f"source={blend_path.relative_to(REPO)}",
            f"output={glb_path.relative_to(REPO)}",
        ]) + "\n"
    )


def main() -> None:
    config = load_config()
    requested = set(get_requested_ids())
    assets = [asset for asset in config["assets"] if not requested or asset["assetId"] in requested]
    missing = requested - {asset["assetId"] for asset in assets}
    if missing:
        raise RuntimeError(f"Unknown asset IDs: {', '.join(sorted(missing))}")
    for asset in assets:
        make_asset(asset)
        print(f"EXPORTED {asset['assetId']}")


if __name__ == "__main__":
    main()
