"""Render the editable Blender library to transparent 3x sprites."""
import bpy,json,os,sys
from pathlib import Path
ROOT=Path(bpy.data.filepath).resolve().parents[3]
OUT=ROOT/'art/clay/renders';OUT.mkdir(parents=True,exist_ok=True)
scene=bpy.context.scene
assets=json.loads(scene['plantboy_assets'])
only=os.environ.get('PLANTBOY_RENDER_ONLY','')
scene.cycles.samples=24
for name in assets:
    bpy.data.collections[name].hide_render=True
    bpy.data.collections[name].hide_viewport=False
# Render each asset independently. This makes production sprites cheap at runtime.
for i,name in enumerate(assets):
    if only and name not in only.split(','):continue
    dest=OUT/(name+'.png')
    if dest.exists() and not os.environ.get('PLANTBOY_RENDER_REPLACE'):continue
    collection=bpy.data.collections[name];collection.hide_render=False
    scene.render.filepath=str(dest)
    bpy.ops.render.render(write_still=True)
    collection.hide_render=True
    print(f'PLANTBOY_RENDER {i+1}/{len(assets)} {name}',flush=True)
print('PLANTBOY_RENDER_COMPLETE',flush=True)
