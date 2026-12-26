"""Turns the pictures and the sound in output/ into output/film.mp4 with Blender.

Blender -b --factory-startup -P make_mp4.py
"""

import wave
from pathlib import Path

import bpy

FPS = 24
folder = Path(__file__).resolve().parent / "output"

with wave.open(str(folder / "f.wav")) as sound:
    length = round(sound.getnframes() / sound.getframerate() * FPS)
frames = 0
while frames < length and (folder / f"f{frames:08}.png").exists():
    frames += 1
if not frames:
    raise SystemExit("There are no pictures in output/.")

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.frame_start, scene.frame_end = 0, frames - 1
scene.view_settings.view_transform = "Standard"
strips = scene.sequence_editor_create().strips
pictures = strips.new_image("pictures", str(folder / "f00000000.png"), 1, 0)
for n in range(1, frames):
    pictures.elements.append(f"f{n:08}.png")
strips.new_sound("sound", str(folder / "f.wav"), 2, 0)

render = scene.render
render.fps = FPS
render.resolution_x, render.resolution_y = pictures.elements[0].orig_width, pictures.elements[0].orig_height
render.image_settings.media_type = "VIDEO"
render.image_settings.file_format = "FFMPEG"
render.ffmpeg.format = "MPEG4"
render.ffmpeg.codec = "H264"
render.ffmpeg.audio_codec = "AAC"
render.ffmpeg.constant_rate_factor = "HIGH"
render.filepath = str(folder / "film.mp4")
bpy.ops.render.render(animation=True)
print(f"FILM {frames} frames, {render.resolution_x}x{render.resolution_y}: {render.filepath}")
