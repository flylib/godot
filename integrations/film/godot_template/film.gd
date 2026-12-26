@tool
class_name Film
extends Node
## The film: 10 seconds in 3D, then 6 seconds in 2D. In the editor, drag `frame` to see any moment.

const PART1 := 240
const TOTAL := 384
const SPOKEN := [ # frame, sound, subtitle, last frame
	[122, "call", "（画外音）小美！", 146],
	[175, "line", "咦？你是谁呀？", 222],
	[PART1 + 103, "spring", "春天来啦！", PART1 + 138],
]
@export_range(0, 383) var frame := 0:
	set(value):
		frame = value
		if is_node_ready():
			show_frame(frame)
var room := Classroom.new()
var street := Street.new()
var _clock := 0.0
var _shown := -1
var _subtitle := Label.new()
var _white := ColorRect.new()
var _voices := {}

func _ready() -> void:
	for s: Array in SPOKEN:
		_voices[s[0]] = AudioStreamPlayer.new()
		_voices[s[0]].stream = load("res://sound/%s.wav" % s[1])
		add_child(_voices[s[0]])
	room.loudness = _loudness("line")
	street.loudness = _loudness("spring")
	add_child(room)
	var page := CanvasLayer.new()
	add_child(page)
	for o: Node in [street, _white, _subtitle]:
		page.add_child(o)
	_white.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_subtitle.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_WIDE)
	_subtitle.offset_top = -140
	_subtitle.offset_bottom = -60
	_subtitle.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var font := SystemFont.new()
	font.font_names = ["PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei"]
	_subtitle.add_theme_font_override("font", font)
	_subtitle.add_theme_font_size_override("font_size", 56)
	_subtitle.add_theme_constant_override("outline_size", 12)
	_subtitle.add_theme_color_override("font_outline_color", Color("1c1420"))
	show_frame(frame)
	if not Engine.is_editor_hint() and "--check" in OS.get_cmdline_user_args():
		print(JSON.stringify(preload("res://check.gd").run(self)))
		get_tree().quit()

func _process(delta: float) -> void:
	if Engine.is_editor_hint():
		return
	# A recording takes every frame. A preview follows the clock, so it may skip some.
	var n := _shown + 1 if OS.has_feature("movie") else int(_clock * 24)
	_clock += minf(delta, 0.1)
	if n >= TOTAL:
		get_tree().quit()
		return
	if n == _shown:
		return
	show_frame(n)
	for start: int in _voices:
		if start > _shown and start <= n:
			_voices[start].play()
	_shown = n

func show_frame(n: int) -> void:
	room.visible = n < PART1
	street.visible = n >= PART1
	if n < PART1:
		room.at(n)
		room.cam.make_current()
	else:
		street.at(n - PART1)
	_white.color = Color(1, 1, 1, maxf(0, 1 - absf(n + .5 - PART1) / 9.0))
	_subtitle.text = ""
	for s: Array in SPOKEN:
		if n >= s[0] and n < s[3]:
			_subtitle.text = s[2]

## How loud a 16-bit mono recording is during each frame, from 0 to 1. It opens the mouth.
func _loudness(sound: String) -> PackedFloat32Array:
	var wav: AudioStreamWAV = load("res://sound/%s.wav" % sound)
	var step := int(wav.mix_rate / 24.0)
	var out := PackedFloat32Array()
	for f in int(wav.data.size() / 2.0 / step):
		var sum := 0.0
		for i in range(f * step, (f + 1) * step, 4):
			sum += pow(wav.data.decode_s16(i * 2) / 32768.0, 2)
		out.append(sqrt(sum / (step / 4.0)))
	var top := 0.0
	for x in out:
		top = maxf(top, x)
	for i in out.size():
		out[i] = minf(1, out[i] / top * 1.25)
	return out
