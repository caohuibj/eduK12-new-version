"""Generate project-authored cross-view stimuli in Blender 4.3 using pinned CC0 MakeHuman geometry.
Invoke blender -b -t 3 -P render.py -- SOURCE_DIRECTORY OUTPUT_DIRECTORY [FIRST_ID LAST_ID].
"""
import bpy, numpy as np, sys, math, json, hashlib
from pathlib import Path
from mathutils import Vector
args=sys.argv[sys.argv.index('--')+1:]
source,output=map(Path,args[:2]); first,last=map(int,args[2:]) if len(args)>2 else (0,43)
output.mkdir(parents=True,exist_ok=True)
for item in json.loads((Path(__file__).parent/'sources.json').read_text()):
    path=source/Path(item['path']).name
    if hashlib.sha256(path.read_bytes()).hexdigest()!=item['sha256']: raise ValueError(str(path))
vertices=[];groups={};group=''
for line in (source/'base.obj').read_text().splitlines():
    if line.startswith('v '):vertices.append(list(map(float,line.split()[1:])))
    elif line.startswith('g '):group=line[2:].strip()
    elif line.startswith('f '):groups.setdefault(group,[]).append([int(v.split('/')[0])-1 for v in line.split()[1:]])
base=np.array(vertices);faces=[f for f in groups['body'] if min(base[j,1] for j in f)>5.82]
indices=sorted(set(i for f in faces for i in f));mapping={i:n for n,i in enumerate(indices)};head_faces=[[mapping[i] for i in f] for f in faces]
eye_indices=[sorted(set(i for f in groups[g] for i in f)) for g in ['joint-l-eye','joint-r-eye']]
targets={}
for file in source.glob('*.target'):
    values=np.loadtxt(file,comments='#',ndmin=2)
    targets[file.stem]=values[:,0].astype(int),values[:,1:4]
pairs=[['head-scale-horiz'],['chin-height'],['chin-width'],['forehead-temple'],['l-cheek-bones','r-cheek-bones'],['nose-scale-horiz'],['nose-scale-vert'],['nose-scale-depth'],['mouth-scale-horiz'],['mouth-lowerlip-height'],['mouth-upperlip-height'],['l-eye-scale','r-eye-scale']]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=28;scene.cycles.use_denoising=False;scene.cycles.seed=19
scene.render.resolution_x=240;scene.render.resolution_y=272;scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG';scene.render.image_settings.color_mode='RGB'
scene.world=bpy.data.worlds.new('Neutral studio');scene.world.use_nodes=True;bg=scene.world.node_tree.nodes['Background'];bg.inputs[0].default_value=(.47,.47,.47,1);bg.inputs[1].default_value=.40
def material(name,color):
    m=bpy.data.materials.new(name);m.diffuse_color=(*color,1);m.use_nodes=True
    bs=m.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(*color,1);bs.inputs['Roughness'].default_value=.72
    return m
skin=material('neutral clay',(.44,.35,.29));white=material('sclera',(.71,.70,.67));iris=material('iris',(.10,.085,.07));black=material('pupil',(.021,.018,.016));brow=material('brows',(.092,.069,.054))
def vec(p):return (p[0],-p[2],p[1])
def aim(obj,target):obj.rotation_euler=(Vector(target)-obj.location).to_track_quat('-Z','Y').to_euler()
focus=(0,-.94,7.29)
bpy.ops.object.camera_add(location=(0,-9,7.29));cam=bpy.context.object;scene.camera=cam;cam.data.type='ORTHO';cam.data.ortho_scale=2.62
for name,position,power,size in [('key',(-3.8,-5,11.7),390,5),('fill',(4,-2,8.5),100,4)]:
    bpy.ops.object.light_add(type='AREA',location=position);l=bpy.context.object;l.name=name;l.data.energy=power;l.data.shape='DISK';l.data.size=size;aim(l,focus)

def blob(center,scale,mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32,ring_count=20,location=vec(center));o=bpy.context.object;o.scale=(scale[0],scale[2],scale[1]);o.data.materials.append(mat)
    for p in o.data.polygons:p.use_smooth=True
    return o
for person in range(first,last+1):
    rng=np.random.default_rng(301900+person);v=base.copy()
    for names in pairs:
        strength=rng.uniform(-1.12,1.12)
        for name in names:
            idx,off=targets[name+('-incr' if strength>=0 else '-decr')];v[idx]+=abs(strength)*off
    mesh=bpy.data.meshes.new('face');mesh.from_pydata([vec(v[j]) for j in indices],[],head_faces);mesh.update()
    head=bpy.data.objects.new('face',mesh);scene.collection.objects.link(head);head.data.materials.append(skin)
    for p in mesh.polygons:p.use_smooth=True
    mut=head.modifiers.new('smooth','SUBSURF');mut.levels=1;mut.render_levels=1
    objects=[head]
    for ix in eye_indices:
        c=v[ix].mean(0);d=.152
        objects.extend([blob(c,(d,d,d),white),blob(c+[0,0,.145],(.062,.062,.010),iris),blob(c+[0,0,.154],(.028,.028,.006),black)])
        # A neutral brow follows the same identity's skin surface on each side.
        brow_pts=[]
        for frac in np.linspace(-1,1,13):
            x=c[0]+frac*.168; y=c[1]+.18+.035*(1-frac**2)
            dist=(v[indices,0]-x)**2+(v[indices,1]-y)**2
            dist[v[indices,2]<c[2]-.12]=np.inf
            closest=np.argsort(dist)[:8];z=v[np.array(indices)[closest],2].max()
            brow_pts.append((x,y,z+.017))
        curve=bpy.data.curves.new('brow','CURVE');curve.dimensions='3D';curve.bevel_depth=.019;curve.bevel_resolution=2
        spline=curve.splines.new('POLY');spline.points.add(len(brow_pts)-1)
        for n,(pt,p) in enumerate(zip(spline.points,brow_pts)):pt.co=(*vec(p),1);pt.radius=.25+.75*math.sin(math.pi*n/(len(brow_pts)-1))
        o=bpy.data.objects.new('brow',curve);scene.collection.objects.link(o);curve.materials.append(brow);objects.append(o)
    for label,degrees in [('front',0),('left',-28),('right',28)]:
        angle=math.radians(degrees);cam.location=(7*math.sin(angle),focus[1]-7*math.cos(angle),focus[2]);aim(cam,focus)
        scene.render.filepath=str(output/('f%02d-%s.png'%(person,label)));bpy.ops.render.render(write_still=True)
    for o in objects:
        data=o.data;bpy.data.objects.remove(o,do_unlink=True)
        if data.users==0:
            (bpy.data.meshes if isinstance(data,bpy.types.Mesh) else bpy.data.curves).remove(data)
