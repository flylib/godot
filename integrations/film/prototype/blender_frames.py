import bpy,sys,json,time
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view as w2c
Q=sys.argv[sys.argv.index("--")+1]; bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene; sc.render.fps=24; bpy.ops.import_scene.gltf(filepath=Q+"/film.glb")
sc.render.resolution_x,sc.render.resolution_y=1920,1080; sc.view_settings.view_transform="AgX"
s=bpy.data.objects.new("Sun",bpy.data.lights.new("Sun","SUN")); s.data.energy=5; s.data.color=(1,.82,.6); s.data.angle=.02; s.rotation_mode="QUATERNION"; s.rotation_quaternion=Vector((7,2.8,-4.4)).to_track_quat("-Z","Y"); sc.collection.objects.link(s)
w=bpy.data.worlds.new("W"); sc.world=w; w.use_nodes=True; w.node_tree.nodes["Background"].inputs[0].default_value=(.6,.78,1,1); w.node_tree.nodes["Background"].inputs[1].default_value=1.1
sc.render.engine="CYCLES"; pr=bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type="METAL"; pr.get_devices(); [setattr(d,"use",d.type=="METAL") for d in pr.devices]; sc.cycles.device="GPU"; sc.cycles.samples=96; sc.cycles.use_denoising=True
for f,c in ((100,"Cam_medium"),(200,"Cam_close"),(40,"Cam_wide")):
    sc.frame_set(f); cam=next(o for o in bpy.data.objects if o.type=="CAMERA" and (o.name.startswith(c) or (o.parent and o.parent.name.startswith(c)))); sc.camera=cam; t=time.time(); sc.render.filepath=f"{Q}/bl/{f:04}.png"; bpy.ops.render.render(write_still=True); print("CHK",f,cam.name,round(cam.data.lens,2),round(time.time()-t,1))
