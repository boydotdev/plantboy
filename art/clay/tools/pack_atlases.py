"""Pack Blender renders into the existing, hash-verified runtime manifest."""
from pathlib import Path
from PIL import Image
import json,hashlib,re,subprocess
ROOT=Path(__file__).resolve().parents[3]
RENDERS=ROOT/'art/clay/renders'
PUBLIC=ROOT/'public/assets'
MANIFEST=PUBLIC/'runtime-manifest.json'
m=json.loads(MANIFEST.read_text())
assets=json.loads((ROOT/'art/clay/source/assets.json').read_text())
ids={key for atlas in m['atlases'] for key in atlas['frames']}
species=['sproutling','dewdrop_radish','sunpetal','puffbean','honeyroot','glowcap','prickleberry','chimebloom','emberchili','frostfern','moonmelon','crownrose']
devices=['sprinkler_totem','drip_line','seed_slinger','harvest_gnome','compost_bin','scarecrow','barrow_bot','bloom_beacon']

def source(frame):
    for kind in species:
        prefix='plant_'+kind+'_'
        if frame.startswith(prefix):
            stage=frame[len(prefix):]
            stage={'damaged':'s3','empowered':'s4','s4b':'s4','seed':'s1'}.get(stage,stage)
            return f'plant_{kind}_{stage}' if stage in ['s1','s2','s3','s4','wilt','husk'] else None
    if frame.startswith('char_p1_'):
        match=re.match(r'char_p1_(.+)_(se|ne)_(\d+)$',frame)
        if match:
            action,facing,index=match.groups();action={'carry_walk':'walk','tend_uproot':'plant','garden_death':'plant','celebrate':'harvest','nap':'idle','ouch':'harvest'}.get(action,action)
            return f'gardener_{action}_{facing}_{(int(index)-1)%4}'
    for kind in devices:
        if frame.startswith('dev_'+kind+'_'):return 'device_'+kind
    if frame.startswith('dev_well'):return 'well'
    if frame.startswith('struct_potting_bench'):return 'bench'
    if frame.startswith('struct_world_tree'):return 'device_world_tree'
    if frame in ['tile_uni_tilled_dry','tile_uni_tilled_wet']:return 'plot_wet' if 'wet' in frame else 'plot_dry'
    match=re.match(r'tile_(meadow|marsh|sunscorch|shadegrove|frostfield|ashland)_ground_(\d)',frame)
    if match:return f'ground_{match[1]}_{(int(match[2])-1)%3+1}'
    if frame.startswith('clay_'):return frame[5:]
    return None

mapping={key:source(key) for key in ids if source(key) in assets}
for name in ['tree_0','tree_1','tree_2','rock','tuft','flowers','plot_locked']:
    mapping['clay_'+name]=name
names=sorted(set(mapping.values()))
images={}
for name in names:
    path=RENDERS/(name+'.png')
    im=Image.open(path).convert('RGBA');box=im.getbbox()
    if box is None:raise ValueError(f'Empty Blender render: {name}')
    # Keep the ground-contact pivot in bounds even when foliage is above the soil.
    x1,y1,x2,y2=box;x1=min(x1,128);x2=max(x2,129);y1=min(y1,192);y2=max(y2,193)
    im=im.crop((x1,y1,x2,y2));images[name]=(im,128-x1,192-y1)

atlases=[];placements={};canvas=Image.new('RGBA',(1024,1024));x=y=2;row=0
CLAY=PUBLIC/'clay';CLAY.mkdir(exist_ok=True)

def flush():
    global canvas,x,y,row
    index=len(atlases);path=CLAY/f'garden-{index}.png';canvas.save(path,optimize=True)
    atlas={'id':f'clay_{index}','category':'clay','image':f'/assets/clay/garden-{index}.png','width':1024,'height':1024,'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'format':'RGBA PNG-32','padding':2,'allowRotation':False,'frames':{}}
    atlases.append(atlas);canvas=Image.new('RGBA',(1024,1024));x=y=2;row=0
for name in sorted(names,key=lambda n:(-images[n][0].height,n)):
    im,ax,ay=images[name]
    if x+im.width+2>1024:x=2;y+=row+4;row=0
    if y+im.height+2>1024:flush()
    canvas.alpha_composite(im,(x,y))
    placements[name]=(len(atlases),{'x':x,'y':y,'width':im.width,'height':im.height,'sourceWidth':im.width,'sourceHeight':im.height,'anchorX':ax,'anchorY':ay,'resolution':3})
    x+=im.width+4;row=max(row,im.height)
flush()
for frame,name in mapping.items():
    index,geometry=placements[name];atlases[index]['frames'][frame]=dict(geometry)
legacy=[a for a in m['atlases'] if not a['id'].startswith('clay_')]
for a in legacy:a['frames']={k:v for k,v in a['frames'].items() if k not in mapping}
m['atlases']=legacy+atlases
m['assetVersion']='2.0.0-clay'
m['paletteVersion']='plantboy-clay-v1'
m['constraints']['clayResolution']=3
m['constraints']['paletteScope']='Plantboy 48 remains the legacy interface palette; clay world sprites are full-color Blender renders.'
m.pop('manifestSha256',None)
# Match the browser's localeCompare ordering and JSON number serialization exactly.
canonical_hash = """
import { createHash } from 'node:crypto';
let input='';for await (const chunk of process.stdin) input+=chunk;
const stable = v => Array.isArray(v) ? v.map(stable) : v !== null && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,stable(v)])) : v;
process.stdout.write(createHash('sha256').update(JSON.stringify(stable(JSON.parse(input)))).digest('hex'));
"""
m['manifestSha256']=subprocess.check_output(['node','--input-type=module','-e',canonical_hash],input=json.dumps(m).encode()).decode()
MANIFEST.write_text(json.dumps(m,indent=2,ensure_ascii=False)+'\n')
ICONS=CLAY/'icons';ICONS.mkdir(exist_ok=True)
for prefix,rows in [('seed',species),('device',devices)]:
  for name in rows:
    model='plant_'+name+'_s4' if prefix=='seed' else 'device_'+name
    image=images[model][0].copy();image.thumbnail((72,72),Image.Resampling.LANCZOS)
    icon=Image.new('RGBA',(80,80));icon.alpha_composite(image,((80-image.width)//2,(80-image.height)//2));icon.save(ICONS/(prefix+'_'+name+'.png'),optimize=True)
icon=images['gardener_idle_se_0'][0].copy();icon.thumbnail((80,80),Image.Resampling.LANCZOS);icon.save(ICONS/'gardener.png',optimize=True)
print(json.dumps({'atlasCount':len(atlases),'uniqueModels':len(names),'replacedFrames':len(mapping),'atlasBytes':sum((CLAY/f'garden-{i}.png').stat().st_size for i in range(len(atlases)))}))
