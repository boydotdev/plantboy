#!/usr/bin/env node

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import validator from "gltf-validator";

const toolsDir = dirname(fileURLToPath(import.meta.url));
const art3d = dirname(toolsDir);
const repo = dirname(dirname(art3d));
const config = JSON.parse(readFileSync(join(toolsDir, "proof_assets.json"), "utf8"));
const budgets = {
  hero_player_actor: { triangles: 2500, materials: 2, joints: 32 },
  plant: { triangles: 400, materials: 1, joints: 0 },
  ground_tile: { triangles: 64, materials: 1, joints: 0 },
  regular_structure: { triangles: 1000, materials: 2, joints: 0 }
};

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function equalJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function parseGlb(path) {
  const bytes = readFileSync(path);
  if (bytes.readUInt32LE(0) !== 0x46546c67) throw new Error("Not a GLB: " + path);
  if (bytes.readUInt32LE(4) !== 2) throw new Error("Expected GLB version 2: " + path);
  if (bytes.readUInt32LE(8) !== bytes.length) throw new Error("GLB declared length mismatch: " + path);
  const jsonLength = bytes.readUInt32LE(12);
  if (bytes.readUInt32LE(16) !== 0x4e4f534a) throw new Error("Missing GLB JSON chunk: " + path);
  const jsonEnd = 20 + jsonLength;
  let binOffset = null;
  if (jsonEnd < bytes.length) {
    if (bytes.readUInt32LE(jsonEnd + 4) !== 0x004e4942) throw new Error("Missing GLB BIN chunk: " + path);
    binOffset = jsonEnd + 8;
  }
  return { bytes, binOffset, json: JSON.parse(bytes.subarray(20, jsonEnd).toString("utf8").trim()) };
}

function accessorFloats(parsed, gltf, accessorIndex) {
  const accessor = gltf.accessors[accessorIndex];
  if (!accessor || accessor.componentType !== 5126 || accessor.sparse) throw new Error("Expected dense FLOAT accessor " + accessorIndex);
  const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type];
  const view = gltf.bufferViews[accessor.bufferView];
  if (!components || !view || parsed.binOffset === null) throw new Error("Invalid animation accessor " + accessorIndex);
  const stride = view.byteStride || components * 4;
  const start = parsed.binOffset + (view.byteOffset || 0) + (accessor.byteOffset || 0);
  const values = [];
  for (let index = 0; index < accessor.count; index += 1) {
    const value = [];
    for (let component = 0; component < components; component += 1) value.push(parsed.bytes.readFloatLE(start + index * stride + component * 4));
    values.push(value);
  }
  return values;
}

function nodeTrs(node) {
  return {
    translation: node.translation || [0, 0, 0],
    rotation: node.rotation || [0, 0, 0, 1],
    scale: node.scale || [1, 1, 1]
  };
}

function transformPoint(point, node) {
  const trs = nodeTrs(node);
  let x = point[0] * trs.scale[0];
  let y = point[1] * trs.scale[1];
  let z = point[2] * trs.scale[2];
  const qx = trs.rotation[0], qy = trs.rotation[1], qz = trs.rotation[2], qw = trs.rotation[3];
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  x += qw * tx + (qy * tz - qz * ty);
  y += qw * ty + (qz * tx - qx * tz);
  z += qw * tz + (qx * ty - qy * tx);
  return [x + trs.translation[0], y + trs.translation[1], z + trs.translation[2]];
}

function buildParents(nodes) {
  const parents = new Map();
  nodes.forEach((node, index) => (node.children || []).forEach((child) => parents.set(child, index)));
  return parents;
}

function worldPoint(point, nodeIndex, nodes, parents) {
  let out = point;
  let cursor = nodeIndex;
  while (cursor !== undefined) {
    out = transformPoint(out, nodes[cursor]);
    cursor = parents.get(cursor);
  }
  return out;
}

function meshBounds(gltf, sceneRoots) {
  const nodes = gltf.nodes || [];
  const parents = buildParents(nodes);
  const reachable = new Set();
  const visit = (index) => {
    if (reachable.has(index)) return;
    reachable.add(index);
    (nodes[index].children || []).forEach(visit);
  };
  sceneRoots.forEach(visit);
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const index of reachable) {
    const node = nodes[index];
    if (node.mesh === undefined) continue;
    const mesh = gltf.meshes[node.mesh];
    for (const primitive of mesh.primitives || []) {
      const accessor = gltf.accessors[primitive.attributes.POSITION];
      if (!accessor.min || !accessor.max) throw new Error("POSITION lacks min/max for " + mesh.name);
      for (const x of [accessor.min[0], accessor.max[0]]) {
        for (const y of [accessor.min[1], accessor.max[1]]) {
          for (const z of [accessor.min[2], accessor.max[2]]) {
            const point = worldPoint([x, y, z], index, nodes, parents);
            for (let axis = 0; axis < 3; axis += 1) {
              low[axis] = Math.min(low[axis], point[axis]);
              high[axis] = Math.max(high[axis], point[axis]);
            }
          }
        }
      }
    }
  }
  return { min: low, max: high, dimensions: low.map((value, axis) => high[axis] - value) };
}

function triangles(gltf) {
  let total = 0;
  for (const mesh of gltf.meshes || []) {
    for (const primitive of mesh.primitives || []) {
      if ((primitive.mode || 4) !== 4) throw new Error("Non-triangle primitive in " + mesh.name);
      const count = primitive.indices === undefined
        ? gltf.accessors[primitive.attributes.POSITION].count
        : gltf.accessors[primitive.indices].count;
      total += count / 3;
    }
  }
  return total;
}

function tolerance(value, expected, epsilon, message, errors) {
  if (Math.abs(value - expected) > epsilon) errors.push(message + ": " + value + " !== " + expected);
}

function checkAsset(asset) {
  const id = asset.assetId;
  const sidecarPath = join(art3d, "manifests", id + ".asset.json");
  const glbPath = join(art3d, "exports", id, id + "_lod0.glb");
  const blendPath = join(art3d, "source", id, id + ".blend");
  const errors = [];
  const sidecar = JSON.parse(readFileSync(sidecarPath, "utf8"));
  const parsed = parseGlb(glbPath);
  const gltf = parsed.json;
  const rootName = "ROOT_" + id;
  if (sidecar.kind !== asset.kind || sidecar.budgetClass !== asset.budgetClass) errors.push("sidecar kind or budget class mismatch");
  const rootIndex = (gltf.nodes || []).findIndex((node) => node.name === rootName);
  if (rootIndex < 0) errors.push("missing root node " + rootName);
  const scene = gltf.scenes && gltf.scenes[gltf.scene || 0];
  const roots = scene && scene.nodes || [];
  if (roots.length !== 1 || roots[0] !== rootIndex) errors.push("scene must have one declared ROOT node");
  const root = rootIndex < 0 ? {} : gltf.nodes[rootIndex];
  const rootTrs = nodeTrs(root);
  ["translation", "rotation", "scale"].forEach((field) => {
    const expected = field === "rotation" ? [0, 0, 0, 1] : field === "scale" ? [1, 1, 1] : [0, 0, 0];
    rootTrs[field].forEach((value, index) => tolerance(value, expected[index], 0.000001, "root " + field, errors));
  });
  if ((gltf.extensionsRequired || []).length || (gltf.extensionsUsed || []).length) errors.push("core GLB must not require or use extensions");
  if ((gltf.cameras || []).length || (gltf.extensions || {}).KHR_lights_punctual) errors.push("GLB must not include camera or light");
  if (!gltf.asset || !gltf.asset.copyright) errors.push("GLB asset copyright missing");
  for (const buffer of gltf.buffers || []) if (buffer.uri) errors.push("external buffer URI found");
  for (const image of gltf.images || []) if (image.uri) errors.push("external image URI found");
  const namedLists = [
    ["node", (gltf.nodes || []).map((entry) => entry.name)],
    ["mesh", (gltf.meshes || []).map((entry) => entry.name)],
    ["material", (gltf.materials || []).map((entry) => entry.name)],
    ["animation", (gltf.animations || []).map((entry) => entry.name)]
  ];
  const names = namedLists.flatMap(([, list]) => list.filter(Boolean));
  for (const [kind, list] of namedLists) {
    const populated = list.filter(Boolean);
    if (new Set(populated).size !== populated.length) errors.push("duplicate " + kind + " names");
  }
  for (const name of names) {
    if (name.includes(".001")) errors.push("numeric Blender suffix found: " + name);
    if (/\s/.test(name)) errors.push("space in exported name: " + name);
  }
  for (const mesh of gltf.meshes || []) {
    if (!mesh.name || !mesh.name.startsWith("GEO_" + id + "_lod0_")) errors.push("invalid mesh name: " + mesh.name);
  }
  const materialNames = (gltf.materials || []).map((material) => material.name).sort();
  const declaredMaterialNames = sidecar.materials.map((material) => material.name).sort();
  if (!equalJson(materialNames, declaredMaterialNames)) errors.push("GLB materials do not match the sidecar");
  for (const material of gltf.materials || []) {
    if (material.doubleSided) errors.push("double-sided material without a leaf/petal justification: " + material.name);
    if ((material.alphaMode || "OPAQUE") !== "OPAQUE") errors.push("non-opaque material: " + material.name);
    if (!material.pbrMetallicRoughness) errors.push("non-core PBR material: " + material.name);
  }
  const expectedExtras = {
    schemaVersion: 1,
    assetId: id,
    assetVersion: sidecar.assetVersion,
    unit: "meter",
    axes: sidecar.axes,
    dimensionsMeters: sidecar.dimensionsMeters,
    pivot: sidecar.pivot,
    footprint: sidecar.footprint,
    collision: sidecar.collision,
    sockets: sidecar.sockets,
    lod: { lodExempt: true, files: [id + "_lod0.glb"] }
  };
  if (!root.extras || !equalJson(root.extras.plantboy, expectedExtras)) errors.push("root extras.plantboy does not match sidecar");
  const socketNodes = (gltf.nodes || []).filter((node) => (node.name || "").startsWith("SOCKET_"));
  const socketNames = socketNodes.map((node) => node.name).sort();
  const declaredSocketNames = sidecar.sockets.map((socket) => socket.name).sort();
  if (!equalJson(socketNames, declaredSocketNames)) errors.push("GLB sockets do not match the sidecar");
  const parents = buildParents(gltf.nodes || []);
  for (const socket of sidecar.sockets) {
    const socketIndex = (gltf.nodes || []).findIndex((node) => node.name === socket.name);
    if (socketIndex < 0) continue;
    const node = gltf.nodes[socketIndex];
    if (!node.extras || node.extras.purpose !== socket.purpose || node.extras.parent !== socket.parent) {
      errors.push("socket extras mismatch: " + socket.name);
    }
    const parentIndex = parents.get(socketIndex);
    const parentName = parentIndex === undefined ? undefined : gltf.nodes[parentIndex].name;
    if (parentName !== socket.parent) errors.push("socket parent mismatch: " + socket.name);
  }
  const bounds = meshBounds(gltf, roots);
  bounds.dimensions.forEach((dimension, index) => tolerance(dimension, sidecar.dimensionsMeters[index], 0.001, "bounds dimension " + index, errors));
  if (sidecar.pivot.translation[1] !== 0) errors.push("sidecar root pivot must sit on Y=0");
  const counts = {
    triangles: triangles(gltf),
    materials: materialNames.length,
    textures: (gltf.images || []).length,
    joints: (gltf.nodes || []).filter((node) => (node.name || "").startsWith("JNT_")).length
  };
  const budget = budgets[asset.budgetClass];
  if (counts.triangles > budget.triangles) errors.push("triangle budget exceeded: " + counts.triangles + " > " + budget.triangles);
  if (counts.materials > budget.materials) errors.push("material budget exceeded: " + counts.materials + " > " + budget.materials);
  if (budget.joints && counts.joints > budget.joints) errors.push("joint budget exceeded: " + counts.joints + " > " + budget.joints);
  if (!sidecar.lodExempt || !Array.isArray(sidecar.lods) || sidecar.lods.length !== 1) {
    errors.push("LOD-exempt asset must map a single canonical LOD0");
  } else {
    const lod = sidecar.lods[0];
    const expectedFile = "art/3d/exports/" + id + "/" + id + "_lod0.glb";
    const thresholds = ["at_least_96", "40_to_95", "below_40"];
    if (lod.level !== 0 || lod.file !== expectedFile || !equalJson(lod.appliesAt, thresholds) || lod.triangleCount !== counts.triangles) {
      errors.push("LOD0 mapping or measured triangle count mismatch");
    }
  }
  if (!equalJson(sidecar.measured, counts)) errors.push("sidecar measured counts do not match GLB");
  if (asset.clips.length) {
    if (!equalJson(sidecar.clips, asset.clips)) errors.push("sidecar clip metadata does not match proof definition");
    const namesFound = (gltf.animations || []).map((animation) => animation.name).sort();
    const namesExpected = asset.clips.map((clip) => clip.name).sort();
    if (!equalJson(namesFound, namesExpected)) errors.push("animation names do not match declared clips");
    const jointRootIndex = (gltf.nodes || []).findIndex((node) => node.name === "JNT_root");
    for (const clip of asset.clips) {
      const animation = (gltf.animations || []).find((entry) => entry.name === clip.name);
      if (!animation) continue;
      for (const sampler of animation.samplers || []) {
        const times = accessorFloats(parsed, gltf, sampler.input).map((value) => value[0]);
        if (times.length < 2) errors.push("animation " + clip.name + " needs at least two samples");
        for (let index = 0; index < times.length; index += 1) {
          if (!Number.isFinite(times[index])) errors.push("non-finite sample time in " + clip.name);
          if (index && Math.abs((times[index] - times[index - 1]) - 1 / 60) > 0.00001) {
            errors.push("animation " + clip.name + " is not sampled at 60 Hz");
            break;
          }
        }
      }
      for (const channel of animation.channels || []) {
        const sampler = animation.samplers[channel.sampler];
        const input = gltf.accessors[sampler.input];
        tolerance(input.min[0], 0, 0.0001, "animation " + clip.name + " must start at zero", errors);
        tolerance(input.max[0], clip.duration, 0.001, "animation duration " + clip.name, errors);
        if (channel.target.node === rootIndex) errors.push("root motion channel in " + clip.name);
        const values = accessorFloats(parsed, gltf, sampler.output);
        if (channel.target.node === jointRootIndex && channel.target.path === "translation") {
          for (const value of values) {
            if (Math.abs(value[0]) > 0.00001 || Math.abs(value[2]) > 0.00001) {
              errors.push("JNT_root has X/Z root motion in " + clip.name);
              break;
            }
          }
        }
        if (channel.target.path === "rotation") {
          for (const value of values) {
            const magnitude = Math.hypot(...value);
            if (!value.every(Number.isFinite) || Math.abs(magnitude - 1) > 0.001) {
              errors.push("non-normalized rotation sample in " + clip.name);
              break;
            }
          }
        }
      }
    }
    for (const joint of ["JNT_root", "JNT_spine", "JNT_head", "JNT_hand_r"]) {
      if (!(gltf.nodes || []).some((node) => node.name === joint)) errors.push("missing deform joint " + joint);
    }
  } else if ((gltf.animations || []).length) {
    errors.push("static asset includes animations");
  }
  if (!sidecar.rights || sidecar.rights.status !== "project_original" || sidecar.rights.approved !== true) errors.push("rights approval missing");
  if (sidecar.sha256.sourceBlend !== sha256(blendPath)) errors.push("source blend hash mismatch");
  if (sidecar.sha256.lod0Glb !== sha256(glbPath)) errors.push("GLB hash mismatch");
  if (!existsSync(resolve(repo, sidecar.provenance))) errors.push("provenance path missing");
  return { id, sidecarPath, glbPath, sidecar, gltf, bounds, counts, errors };
}

async function validateOne(asset) {
  const result = checkAsset(asset);
  const validatorReport = await validator.validateBytes(new Uint8Array(readFileSync(result.glbPath)), {
    uri: basename(result.glbPath),
    format: "glb",
    maxIssues: 0,
    writeTimestamp: false
  });
  if (validatorReport.issues.numErrors || validatorReport.issues.numWarnings) {
    result.errors.push("Khronos validator reported " + validatorReport.issues.numErrors + " errors and " + validatorReport.issues.numWarnings + " warnings");
  }
  const report = {
    schemaVersion: 1,
    assetId: result.id,
    exportProfile: "plantboy_gltf_core_v1",
    validator: { package: "gltf-validator", version: validator.version(), report: validatorReport },
    contract: {
      pass: result.errors.length === 0,
      errors: result.errors,
      dimensionsMeters: result.bounds.dimensions.map((value) => Number(value.toFixed(6))),
      bounds: result.bounds,
      counts: result.counts,
      lodExempt: true,
      glbSha256: sha256(result.glbPath)
    }
  };
  const reportPath = join(art3d, "exports", result.id, result.id + ".validation.json");
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
  result.sidecar.measured = result.counts;
  result.sidecar.lodExempt = true;
  result.sidecar.lods = [{
    level: 0,
    file: "art/3d/exports/" + result.id + "/" + result.id + "_lod0.glb",
    screenHeightCssPx: { minimum: 0 },
    appliesAt: ["at_least_96", "40_to_95", "below_40"],
    triangleCount: result.counts.triangles
  }];
  result.sidecar.sha256.validationReport = sha256(reportPath);
  writeFileSync(result.sidecarPath, JSON.stringify(result.sidecar, null, 2) + "\n");
  console.log(result.id + ": " + (report.contract.pass ? "PASS" : "FAIL") + " triangles=" + result.counts.triangles);
  return report.contract.pass;
}

const requested = process.argv.slice(2);
const selected = requested.length ? config.assets.filter((asset) => requested.includes(asset.assetId)) : config.assets;
if (!selected.length || selected.length !== (requested.length || selected.length)) {
  throw new Error("Unknown asset id supplied to validate_glb.mjs");
}
const outcomes = await Promise.all(selected.map(validateOne));
if (outcomes.some((value) => !value)) process.exitCode = 1;
