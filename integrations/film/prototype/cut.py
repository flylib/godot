import bpy,sys
Q=sys.argv[sys.argv.index("--")+1]; bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene; r=sc.render; r.fps=24; r.resolution_x,r.resolution_y=1920,1080; sc.frame_start=0; sc.frame_end=239; sc.view_settings.view_transform="Standard"
st=sc.sequence_editor_create().strips; i=st.new_image("pic",Q+"/frames/0000.png",1,0); [i.elements.append(f"{f:04}.png") for f in range(1,240)]
font=bpy.data.fonts.load("/System/Library/Fonts/PingFang.ttc")
for n,(w,a,b,x) in enumerate((("call",122,146,"（画外音）小美！"),("line",175,222,"咦？你是谁呀？"))):
    st.new_sound(w,f"{Q}/{w}.wav",2,a); t=st.new_effect(name=w+"t",type="TEXT",channel=3,frame_start=a,length=b-a); t.text=x; t.font=font; t.font_size=58; t.location=(.5,.09); t.use_outline=True; t.outline_color=(0,0,0,1)
r.image_settings.media_type="VIDEO"; r.image_settings.file_format="FFMPEG"; r.ffmpeg.format="MPEG4"; r.ffmpeg.codec="H264"; r.ffmpeg.audio_codec="AAC"; r.ffmpeg.constant_rate_factor="HIGH"; r.filepath=Q+"/program-film.mp4"; bpy.ops.render.render(animation=True)
sc.frame_end=239; bpy.ops.wm.read_factory_settings(use_empty=True); sc=bpy.context.scene; sc.render.resolution_x,sc.render.resolution_y=1280,720; sc.view_settings.view_transform="Standard"; st=sc.sequence_editor_create().strips; m=st.new_movie("m",Q+"/program-film.mp4",1,0); a=st.new_sound("a",Q+"/program-film.mp4",2,0); print("CHK",m.frame_duration,a.frame_duration); sc.frame_set(190); sc.render.filepath=Q+"/sub.png"; bpy.ops.render.render(write_still=True)
