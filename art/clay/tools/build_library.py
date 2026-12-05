"""Author Plantboy's clay asset library. Run inside Blender (including through Blender MCP)."""
import bpy, math, random, json, os
from pathlib import Path
from mathutils import Vector

ROOT = Path(os.environ['PLANTBOY_ROOT']) if 'PLANTBOY_ROOT' in os.environ else Path(__file__).resolve().parents[3]
OUT = ROOT / 'art/clay/source'
OUT.mkdir(parents=True, exist_ok=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
for collection in list(bpy.data.collections):
    if collection.name != 'Collection': bpy.data.collections.remove(collection)
SCENE=bpy.context.scene
SCENE.render.engine='CYCLES'
SCENE.cycles.samples=24
SCENE.cycles.use_denoising=True
SCENE.render.resolution_x=256
SCENE.render.resolution_y=256
SCENE.render.resolution_percentage=100
SCENE.render.film_transparent=True
SCENE.render.image_settings.file_format='PNG'
SCENE.render.image_settings.color_mode='RGBA'
SCENE.view_settings.view_transform='Standard'
SCENE.view_settings.look='Medium High Contrast' if 'Medium High Contrast' in [] else 'None'
SCENE.view_settings.exposure=0
SCENE.world.color=(.35,.35,.35)
SCENE.world.use_nodes=True
SCENE.world.node_tree.nodes['Background'].inputs[0].default_value=(.82,.79,.64,1)
SCENE.world.node_tree.nodes['Background'].inputs[1].default_value=.65

def linear(v): return v/12.92 if v<.04045 else ((v+.055)/1.055)**2.4

def material(name,color,texture=0):
    mat=bpy.data.materials.new(name);mat.use_nodes=True
    shader=mat.node_tree.nodes.get('Principled BSDF')
    rgb=tuple(linear(int(color[i:i+2],16)/255) for i in (0,2,4))
    shader.inputs['Base Color'].default_value=(*rgb,1)
    shader.inputs['Roughness'].default_value=.88
    if texture:
        noise=mat.node_tree.nodes.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=28
        bump=mat.node_tree.nodes.new('ShaderNodeBump');bump.inputs['Strength'].default_value=texture;bump.inputs['Distance'].default_value=.035
        mat.node_tree.links.new(noise.outputs['Fac'],bump.inputs['Height']);mat.node_tree.links.new(bump.outputs['Normal'],shader.inputs['Normal'])
    return mat

M={k:material(k,c,t) for k,c,t in [
 ('grass','AFB36B',.23),('grass2','B3B66F',.23),('grass3','AAAF66',.23),('leaf','859C49',.15),('leafLight','A4B45A',.10),('leafDark','517B3D',.1),
 ('earth','A46C3A',.3),('soil','6B482E',.22),('wet','523824',.2),('furrow','805735',.15),('rock','A8A487',.25),('rockDark','807B5F',.2),
 ('wood','927041',.2),('woodLight','B39661',.2),('trunk','77542F',.3),('cream','F6E5B6',.12),('straw','EED18C',.2),('ribbon','B88242',.12),
 ('skin','DDA36C',.08),('cheek','D68E69',.1),('eye','2E3020',0),('blue','5795A0',.1),('water','69AFB1',.1),('copper','BC8548',.16),
 ('radish','D47E62',.15),('yellow','F0C25D',.1),('gold','C79336',.15),('purple','9882B8',.1),('pink','D991A0',.1),('bell','779BC5',.1),
 ('wilt','A29658',.18),('husk','8F7860',.2),('snow','D6E7E3',.12),('ash','8B827A',.3),('sand','D7BE84',.2),('marsh','879B6D',.22),('shade','768A69',.18)
]}
ASSETS={}; current=None

def asset(name):
    global current
    current=bpy.data.collections.new(name);SCENE.collection.children.link(current);ASSETS[name]={'objects':[]}
    return current

def add(obj,mat,name=None):
    if name:obj.name=name
    for coll in list(obj.users_collection):coll.objects.unlink(obj)
    current.objects.link(obj)
    if mat:obj.data.materials.append(M[mat] if isinstance(mat,str) else mat)
    ASSETS[current.name]['objects'].append(obj.name)
    return obj

def ball(loc,scale,mat,sub=2):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub,radius=1,location=loc)
    obj=add(bpy.context.object,mat);obj.scale=scale
    for face in obj.data.polygons:face.use_smooth=True
    return obj

def box(loc,scale,mat,bevel=.06):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc);obj=add(bpy.context.object,mat);obj.scale=scale
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    if bevel:
        modifier=obj.modifiers.new('Soft clay edges','BEVEL');modifier.width=bevel;modifier.segments=3
        obj.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
    return obj

def cylinder(loc,radius,depth,mat,vertices=24):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices,radius=radius,depth=depth,location=loc)
    obj=add(bpy.context.object,mat)
    bevel=obj.modifiers.new('Rounded rim','BEVEL');bevel.width=.025;bevel.segments=2
    obj.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
    return obj

def stem(a,b,r,mat='leafDark'):
    delta=Vector(b)-Vector(a);obj=cylinder((Vector(a)+Vector(b))/2,r,delta.length,mat,12);obj.rotation_mode='QUATERNION';obj.rotation_quaternion=delta.to_track_quat('Z','Y');return obj

def ring(loc,major,minor,mat,rotation=(0,0,0)):
    bpy.ops.mesh.primitive_torus_add(major_segments=32,minor_segments=8,location=loc,major_radius=major,minor_radius=minor,rotation=rotation)
    return add(bpy.context.object,mat)

def leaf(a,b,width=.13,mat='leaf'):
    delta=Vector(b)-Vector(a);obj=ball((Vector(a)+Vector(b))/2,(width,.065,delta.length*.62),mat)
    obj.rotation_mode='QUATERNION';obj.rotation_quaternion=delta.to_track_quat('Z','Y');return obj

def soilbase():
    ball((0,0,.025),(.36,.29,.065),'soil')
    for x,y in [(-.25,.15),(.23,.18),(-.20,-.20),(.25,-.17)]:ball((x,y,.035),(.07,.055,.04),'furrow',1)

def eyes(z=.42,spread=.085,y=-.22):
    for x in [-spread,spread]:ball((x,y,z),(.023,.019,.033),'eye')

def flower(x,y,z,color='yellow',radius=.22):
    ball((x,y,z),(radius*.43,radius*.43,.08),'gold')
    for i in range(7):
        angle=i*math.tau/7
        obj=ball((x+math.cos(angle)*radius*.65,y+math.sin(angle)*radius*.65,z+.015),(radius*.48,radius*.25,.065),color);obj.rotation_euler.z=angle

# Tile tops are continuous; the deeper earth sits below the walkable plane.
for biome,mat in [('meadow','grass'),('sunscorch','sand'),('shadegrove','shade'),('marsh','marsh'),('frostfield','snow'),('ashland','ash')]:
  for variant in range(1,4):
    asset(f'ground_{biome}_{variant}')
    box((0,0,-.35),(1.035,1.035,.70),'earth' if biome!='ashland' else 'ash',.14)
    box((0,0,-.04),(1.04,1.04,.18),mat if variant==1 or biome!='meadow' else f'grass{variant}',.085)
    rng=random.Random(variant*23)
    for i in range(7):
      x,y=rng.uniform(-.44,.44),rng.uniform(-.44,.44)
      ball((x,y,.048),(rng.uniform(.017,.04),.022,.014),mat,1)
for name,mat in [('plot_dry','soil'),('plot_wet','wet'),('plot_locked','grass3')]:
    asset(name);box((0,0,.053),(.89,.89,.08),mat,.09)
    if name!='plot_locked':
      for y in [-.28,-.09,.10,.29]:
        box((0,y,.082),(.73,.095,.038),'furrow' if name=='plot_dry' else 'soil',.04)
    else:
      for x,y in [(-.32,-.32),(.32,.32)]:cylinder((x,y,.15),.035,.25,'wood')

species=['sproutling','dewdrop_radish','sunpetal','puffbean','honeyroot','glowcap','prickleberry','chimebloom','emberchili','frostfern','moonmelon','crownrose']
for kind in species:
  for stage in ['s1','s2','s3','s4','wilt','husk']:
    asset(f'plant_{kind}_{stage}');soilbase()
    if stage=='husk':
      stem((0,0,.06),(.07,0,.48),.035,'husk');leaf((0,0,.25),(-.22,0,.18),.085,'husk');leaf((.02,0,.38),(.23,0,.27),.09,'husk');continue
    scale={'s1':.42,'s2':.62,'s3':.82,'s4':1,'wilt':.8}[stage]
    wilt=stage=='wilt';green='wilt' if wilt else 'leaf';bright='wilt' if wilt else 'leafLight'
    start=len(current.objects)
    if kind=='sproutling':
      ball((0,0,.23),(.20,.17,.24),green);stem((0,0,.22),(0,0,.58),.035,green)
      leaf((0,0,.46),(-.34,.02,.80 if not wilt else .33),.16,bright);leaf((0,0,.49),(.34,.02,.85 if not wilt else .35),.17,green);eyes(.26,.065,-.16)
    elif kind in ['dewdrop_radish','honeyroot','moonmelon']:
      col={'dewdrop_radish':'radish','honeyroot':'gold','moonmelon':'blue'}[kind]
      ball((0,0,.26),(.31,.29,.28),col);eyes(.31,.09,-.27)
      for i in range(3):
        x=(i-1)*.23;leaf((0,0,.47),(x,.03,.90+.12*(i%2) if not wilt else .43),.12,bright if i%2 else green)
      if kind=='honeyroot':
        for z in [.14,.27,.38]:ring((0,0,z),.255,.013,'yellow')
      if kind=='moonmelon':
        for i in range(6):
          ring((0,0,.26),.29,.012,'cream',(math.pi/2,0,i*math.pi/6))
    elif kind in ['sunpetal','crownrose','chimebloom']:
      stem((0,0,.08),(0,0,.77),.045,green)
      leaf((0,0,.2),(-.33,.01,.48),.14,bright);leaf((0,0,.30),(.29,.0,.57),.15,green)
      if kind=='chimebloom':
        stem((0,0,.76),(.22,0,.76),.03,green);ball((.23,0,.67),(.18,.18,.19),'bell');ring((.23,0,.55),.17,.025,'bell')
      elif kind=='crownrose':
        flower(0,0,.79,'pink',.31);flower(0,0,.86,'radish',.20);flower(0,0,.90,'pink',.12)
      else:flower(0,0,.8,'yellow',.34)
    elif kind=='glowcap':
      cylinder((0,0,.29),.09,.49,'cream');ball((0,0,.58),(.40,.36,.25),'purple');ring((0,0,.51),.29,.065,'pink');eyes(.28,.07,-.091)
      for x,y in [(-.18,-.14),(.2,-.1),(.02,.12)]:ball((x,y,.77),(.055,.06,.025),'cream')
    elif kind=='puffbean':
      stem((0,0,.05),(0,0,1),.032,'wood');stem((-.08,0,.05),(.08,0,.82),.04,green)
      for i in range(3):
        ball((.16,-.015,.7-i*.14),(.13,.10,.14),bright)
      leaf((0,0,.3),(-.27,0,.55),.12,green);leaf((0,0,.65),(-.22,0,.87),.10,green)
    elif kind in ['prickleberry','emberchili']:
      stem((0,0,.03),(0,0,.55),.08,'trunk')
      for x,y,z in [(-.18,.03,.40),(.2,.05,.42),(0,.04,.64)]:
        ball((x,y,z),(.24,.20,.24),green)
      for x,y,z in [(-.22,-.17,.44),(.22,-.15,.48),(0,-.13,.7)]:
        ball((x,y,z),(.09,.08,.17 if kind=='emberchili' else .095),'radish' if kind=='emberchili' else 'pink')
    else:
      for i in range(7):
        a=math.tau*i/7;leaf((0,0,.05),(math.cos(a)*.30,math.sin(a)*.30,.65),.085,'blue' if i%2 else 'leafLight')
    for obj in list(current.objects)[start:]:
      obj.location*=scale;obj.scale*=scale
      if wilt:obj.rotation_euler.y+=.25

asset('well')
for row in range(2):
  for i in range(10):
    angle=math.tau*(i+row*.5)/10
    obj=box((.36*math.cos(angle),.36*math.sin(angle),.13+row*.18),(.25,.17,.19),'rock' if i%3 else 'rockDark',.035);obj.rotation_euler.z=angle+math.pi/2
cylinder((0,0,.21),.30,.025,'water')
for x in [-.43,.43]:stem((x,0,.05),(x,0,1.03),.045,'wood')
stem((-.5,0,1.03),(.5,0,1.03),.11,'woodLight');stem((0,0,1.02),(0,0,.43),.015,'cream')
asset('bench')
for x in [-.5,.5]:
  for y in [-.2,.2]:box((x,y,.27),(.1,.1,.54),'wood',.02)
for y in [-.23,-.07,.09,.25]:box((0,y,.59),(1.22,.15,.09),'woodLight',.025)
box((0,0,.17),(1.1,.46,.06),'wood',.02)
for x in [-.36,.0,.37]:
  cylinder((x,0,.71),.105,.20,'earth');ring((x,0,.81),.107,.016,'copper');cylinder((x,0,.813),.082,.005,'soil')
leaf((.35,0,.82),(.40,0,1.01),.045)

for kind in ['sprinkler_totem','drip_line','seed_slinger','harvest_gnome','compost_bin','scarecrow','barrow_bot','bloom_beacon','world_tree']:
  asset('device_'+kind)
  if kind=='sprinkler_totem':
    cylinder((0,0,.06),.22,.11,'rock');ball((0,0,.28),(.20,.18,.24),'copper');stem((0,0,.3),(0,0,.76),.05,'copper');stem((-.30,0,.73),(.30,0,.73),.04,'copper');ring((0,0,.47),.12,.025,'gold');ball((0,0,.80),(.10,.10,.05),'gold')
  elif kind=='drip_line':
    stem((-.44,0,.05),(.44,0,.05),.04,'blue')
    for x in [-.30,0,.30]:stem((x,0,.05),(x,0,.2),.025,'copper')
  elif kind=='harvest_gnome' or kind=='scarecrow':
    ball((0,0,.32),(.25,.18,.32),'leafDark');ball((0,-.02,.71),(.23,.2,.22),'skin');eyes(.76,.075,-.205)
    if kind=='harvest_gnome':
      ball((0,-.10,.52),(.19,.18,.23),'cream')
      bpy.ops.mesh.primitive_cone_add(vertices=24,radius1=.30,radius2=.02,depth=.57,location=(0,0,1.06));add(bpy.context.object,'earth')
      stem((.31,0,.1),(.31,0,.9),.035,'wood');box((.31,0,.88),(.22,.08,.20),'rockDark',.04)
    else:
      cylinder((0,0,.94),.37,.05,'straw');cylinder((0,0,1.02),.23,.16,'straw');stem((-.5,0,.49),(.5,0,.49),.055,'wood');stem((0,0,-.03),(0,0,.3),.055,'wood')
  elif kind in ['seed_slinger','compost_bin','barrow_bot']:
    box((0,0,.26),(.58,.51,.42),'wood',.05)
    for x in [-.23,.23]:box((x,-.26,.27),(.045,.04,.43),'woodLight',.01)
    cylinder((0,0,.50),.25,.07,'soil')
    if kind=='seed_slinger':
      stem((0,0,.5),(0,0,.85),.04,'copper');box((0,0,.81),(.4,.1,.07),'copper',.02)
    elif kind=='barrow_bot':
      for x in [-.31,.31]:ball((x,0,.09),(.06,.16,.16),'rockDark')
      for x in [-.24,.24]:stem((x,.12,.39),(x,.50,.48),.035,'wood')
    else:leaf((0,0,.53),(.22,0,.70),.09)
  elif kind=='bloom_beacon':
    cylinder((0,0,.06),.27,.12,'rock');stem((0,0,.1),(0,0,.7),.08,'copper');ball((0,0,.85),(.23,.23,.28),'yellow');ring((0,0,.68),.23,.04,'copper')
  else:
    cylinder((0,0,.5),.15,1,'trunk')
    for x,y,z in [(-.3,0,1.12),(.35,0,1.23),(0,.12,1.6)]:ball((x,y,z),(.6,.5,.6),'leafLight')

for variant in range(3):
  asset(f'tree_{variant}')
  stem((0,0,0),(0,0,1),.12,'trunk')
  for a in [0,2,4]:stem((0,0,.06),(.27*math.cos(a),.27*math.sin(a),.015),.065,'trunk')
  ball((0,0,1.38),(.58,.50,.73),'leaf',3)
  for row in range(6):
    z=.84+row*.205
    radius=.55*math.sqrt(max(.05,1-((z-1.38)/.75)**2))
    for i in range(10):
      angle=(i+(row%2)*.5+variant*.17)*math.tau/10
      obj=ball((math.cos(angle)*radius,math.sin(angle)*radius*.90,z),(.155,.07,.22),'leafLight' if (i+row)%4==0 else 'leaf')
      obj.rotation_euler.z=angle-math.pi/2
asset('rock');ball((0,0,.18),(.34,.27,.25),'rock',1);ball((.28,.08,.07),(.14,.13,.09),'rockDark',1)
asset('tuft')
for i in range(7):
  a=i*2.4;leaf((0,0,.01),(math.cos(a)*.23,math.sin(a)*.23,.22+.06*(i%3)),.06,'leaf' if i%2 else 'leafLight')
asset('flowers')
for x,y in [(-.12,0),(.12,.13),(.1,-.13)]:
  stem((x,y,0),(x,y,.15),.012);flower(x,y,.15,'cream',.085)

# Four poses per action and direction, with actual arm/leg movement.
for facing in ['se','ne']:
  for action in ['idle','walk','water','plant','harvest']:
    for frame in range(4):
      asset(f'gardener_{action}_{facing}_{frame}')
      swing=math.sin(frame*math.pi/2)
      for x,phase in [(-.12,1),(.12,-1)]:
        y=swing*.11*phase if action=='walk' else 0
        ball((x,y,.10),(.125,.18,.105),'trunk');box((x,y,.30),(.20,.23,.34),'leafDark',.06)
      ball((0,0,.62),(.28,.19,.33),'cream');box((0,-.17,.56),(.36,.05,.39),'leafDark',.05)
      for x in [-.12,.12]:
        box((x,-.185,.73),(.065,.04,.25),'leafDark',.02);ball((x,-.212,.66),(.025,.016,.025),'gold')
      ball((0,0,1.04),(.28,.25,.27),'skin');ball((0,.03,1.14),(.295,.255,.24),'trunk');ball((0,-.12,1.02),(.26,.17,.23),'skin');eyes(1.06,.095,-.28);ball((0,-.3,.99),(.045,.038,.04),'skin')
      for x in [-.28,.28]:ball((x,0,1.02),(.065,.07,.085),'skin')
      cylinder((0,0,1.25),.49,.055,'straw',48);ball((0,0,1.36),(.32,.30,.20),'straw',3);cylinder((0,0,1.31),.307,.09,'ribbon',40)
      # Concentric straw weave stays subtle and survives the small sprite scale.
      for rad in [.34,.39,.44,.48]:ring((0,0,1.28),rad,.008,'cream')
      for x in [-.27,.27]:
        y=-.06 if action=='idle' else -.1-swing*.045
        ball((x,y,.70),(.10,.115,.19),'cream');ball((x,y-.09,.56),(.087,.08,.09),'skin')
      can=Vector((.29,-.22,.44));cylinder(can,.155,.27,'blue');ring(can+Vector((0,0,.14)),.148,.017,'water');cylinder(can+Vector((0,0,.135)),.12,.006,'water');ring(can+Vector((0,0,.26)),.1,.018,'blue',(math.pi/2,0,0));stem(can+Vector((.10,0,0)),can+Vector((.32,0,.17)),.032,'blue');ball(can+Vector((.32,0,.18)),(.045,.05,.065),'blue')
      if action=='water':
        for i in range(4):ball((.59+i*.018,-.22,.50-i*.08+(frame%2)*.015),(.017,.017,.032),'water')
      for obj in current.objects:
        if facing=='ne':
          obj.location.x=-obj.location.x;obj.location.y=-obj.location.y;obj.rotation_euler.z+=math.pi
        if action in ['plant','harvest']:
          obj.location.z*=.9+.025*swing
        elif action=='idle' and obj.location.z>.4:
          obj.location.z+=.014*swing

# Render camera: 2:1 ground diamond, 96 pixels per logical tile (32 px at 3x).
bpy.ops.object.camera_add(location=(8,-8,6.532+1.1));camera=bpy.context.object
camera.rotation_euler=(Vector((0,0,1.1))-camera.location).to_track_quat('-Z','Y').to_euler()
camera.data.type='ORTHO';camera.data.ortho_scale=3.771236166;SCENE.camera=camera
bpy.ops.object.light_add(type='AREA',location=(-3,-4,8));light=bpy.context.object;light.data.energy=550;light.data.shape='DISK';light.data.size=5
light.data.color=(1,.93,.79)
for name in ASSETS:
    bpy.data.collections[name].hide_render=name!='gardener_idle_se_0'
    bpy.data.collections[name].hide_viewport=name!='gardener_idle_se_0'
SCENE['plantboy_assets']=json.dumps(ASSETS)
SCENE['plantboy_anchor']='128,192'
SCENE['plantboy_pixels_per_tile']=96
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'garden-library.blend'))
(OUT/'assets.json').write_text(json.dumps(ASSETS,indent=2)+'\n')
print(f'Plantboy clay library: {len(ASSETS)} assets saved to {OUT}')
