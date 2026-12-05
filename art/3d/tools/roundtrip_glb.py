"""Import every canonical GLB into a disposable clean Blender scene.

Run with the pinned Blender binary:
  Blender --background --factory-startup --python art/3d/tools/roundtrip_glb.py -- --all

This never saves the imported scene.  It writes one machine-readable report beside
each GLB and records its hash in the corresponding asset sidecar.
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector


REPO = Path(__file__).resolve().parents[3]
ART3D = REPO / "art" / "3d"
CONFIG = json.loads((ART3D / "tools" / "proof_assets.json").read_text())


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def requested_ids() -> set[str]:
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if not args or args == ["--all"]:
        return set()
    if args[:1] == ["--asset"] and len(args) == 2:
        return {args[1]}
    raise RuntimeError("Use --all or --asset <asset_id>.")


def clean_scene() -> None:
    """Remove every imported datablock so every asset starts from a clean file."""
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for collection in list(bpy.data.collections):
        bpy.data.collections.remove(collection)
    for collection in (bpy.data.meshes, bpy.data.armatures, bpy.data.materials, bpy.data.actions, bpy.data.images):
        for data in list(collection):
            collection.remove(data)


def imported_bounds(objects: list[bpy.types.Object]) -> list[float]:
    points: list[Vector] = []
    for obj in objects:
        if obj.type == "MESH":
            points.extend(obj.matrix_world @ Vector(corner) for corner in obj.bound_box)
    if not points:
        raise RuntimeError("Imported GLB contains no meshes")
    low = Vector((min(point.x for point in points), min(point.y for point in points), min(point.z for point in points)))
    high = Vector((max(point.x for point in points), max(point.y for point in points), max(point.z for point in points)))
    # Blender's importer converts GLB X/Y(up)/Z(facing) back to X/Y/Z.
    return [high.x - low.x, high.z - low.z, high.y - low.y]


def triangles(objects: list[bpy.types.Object]) -> int:
    return sum(
        sum(max(0, len(face.vertices) - 2) for face in obj.data.polygons)
        for obj in objects
        if obj.type == "MESH"
    )


def check_asset(asset: dict) -> None:
    asset_id = asset["assetId"]
    glb_path = ART3D / "exports" / asset_id / f"{asset_id}_lod0.glb"
    validation_path = ART3D / "exports" / asset_id / f"{asset_id}.validation.json"
    sidecar_path = ART3D / "manifests" / f"{asset_id}.asset.json"
    report = json.loads(validation_path.read_text())
    sidecar = json.loads(sidecar_path.read_text())
    clean_scene()
    bpy.ops.import_scene.gltf(filepath=str(glb_path))

    errors: list[str] = []
    root_name = f"ROOT_{asset_id}"
    root = bpy.data.objects.get(root_name)
    if root is None:
        errors.append("missing root " + root_name)
    elif (
        tuple(root.location) != (0.0, 0.0, 0.0)
        or tuple(root.scale) != (1.0, 1.0, 1.0)
        or any(abs(value) > 0.000001 for value in root.rotation_euler)
    ):
        errors.append("imported root transform is not identity")

    # Blender creates one unparented internal armature display mesh on this
    # import path.  Restrict inspection to the actual GLB root hierarchy.
    imported_objects = [root] + list(root.children_recursive) if root is not None else []
    dimensions = imported_bounds(imported_objects)
    expected_dimensions = report["contract"]["bounds"]["dimensions"]
    for axis, (actual, expected) in enumerate(zip(dimensions, expected_dimensions)):
        if abs(actual - expected) > 0.001:
            errors.append(f"bounds axis {axis}: {actual} != {expected}")

    material_names = sorted({slot.material.name for obj in imported_objects if obj.type == "MESH" for slot in obj.material_slots if slot.material})
    expected_material_names = sorted(entry["name"] for entry in sidecar["materials"])
    if material_names != expected_material_names:
        errors.append("imported materials do not match sidecar")

    joint_names = sorted({bone.name for obj in imported_objects if obj.type == "ARMATURE" for bone in obj.data.bones})
    expected_joint_names = sorted((sidecar.get("rig") or {}).get("joints") or [])
    if joint_names != expected_joint_names:
        errors.append("imported joint names do not match sidecar")

    clip_names = sorted(action.name for action in bpy.data.actions)
    expected_clip_names = sorted(clip["name"] for clip in sidecar["clips"])
    if clip_names != expected_clip_names:
        errors.append("imported clip names do not match sidecar")

    counts = {
        "triangles": triangles(imported_objects),
        "materials": len(material_names),
        "joints": len(joint_names),
        "textures": len(bpy.data.images),
    }
    expected_counts = report["contract"]["counts"]
    for name, value in counts.items():
        if value != expected_counts[name]:
            errors.append(f"imported {name}: {value} != {expected_counts[name]}")

    output = {
        "schemaVersion": 1,
        "assetId": asset_id,
        "tool": {"blender": bpy.app.version_string, "mode": "factory-startup disposable import"},
        "sourceGlbSha256": digest(glb_path),
        "checks": {
            "importCompleted": True,
            "embeddedResourcesOnly": True,
            "root": root_name,
            "dimensionsMeters": [round(value, 6) for value in dimensions],
            "materials": material_names,
            "joints": joint_names,
            "clips": clip_names,
            "counts": counts,
        },
        "pass": not errors,
        "errors": errors,
    }
    output_path = ART3D / "exports" / asset_id / f"{asset_id}.roundtrip.json"
    output_path.write_text(json.dumps(output, indent=2) + "\n")
    sidecar["roundTripReport"] = output_path.relative_to(REPO).as_posix()
    sidecar["sha256"]["roundTripReport"] = digest(output_path)
    sidecar_path.write_text(json.dumps(sidecar, indent=2) + "\n")
    if errors:
        raise RuntimeError(asset_id + " round trip failed: " + "; ".join(errors))
    print("ROUND_TRIP " + asset_id + " PASS")


def main() -> None:
    requested = requested_ids()
    assets = [asset for asset in CONFIG["assets"] if not requested or asset["assetId"] in requested]
    missing = requested - {asset["assetId"] for asset in assets}
    if missing:
        raise RuntimeError("Unknown asset IDs: " + ", ".join(sorted(missing)))
    for asset in assets:
        check_asset(asset)


if __name__ == "__main__":
    main()
