@tool
class_name Classroom
extends Node3D
## Part 1, in 3D: a girl walks in, waves, hears her name. `at` shows any moment.

const FROM := -2.7
const DIST := 2.6
var cue := {arrive = 2.5, wave = [2.9, 4.9], voice = 5.1, turn = 5.35, medium = 2.75, close = 6.3, speak = 7.3}
var girl := Actor.new({skin = "ffdcc6", hair = "4b3142", iris = "4a7fb5", shirt = "ffffff", skirt = "2f4a7d", tie = "e2474b"})
var cam := Camera3D.new()
var sun := DirectionalLight3D.new()
var rim := DirectionalLight3D.new()
var env := Environment.new()
var loudness: PackedFloat32Array

func _init() -> void:
	var wall := Shapes.toon("f3ead8")
	var wood := Shapes.toon("c98f5a")
	var top := Shapes.toon("e2b077")
	var steel := Shapes.toon("8b98a5")
	var frame := Shapes.toon("9a6a43")
	var trim := Shapes.toon("b9c7a8")
	var chalk := Shapes.toon("ffe08a", false)
	var box := func(w: float, h: float, d: float, m: Material, x: float, y: float, z: float, p: Node3D = self) -> MeshInstance3D: return Shapes.add(p, Shapes.box(w, h, d), m, Vector3(x, y, z))
	box.call(9, .1, 9, Shapes.toon("d8a873"), 0, -.05, 2.8)
	for i in 18:
		box.call(.012, .004, 9, Shapes.toon("b98652", false), -4.25 + i * .5, .001, 2.8)
	box.call(9, 3.2, .1, wall, 0, 1.6, -1.25)
	box.call(9, .9, .02, trim, 0, .45, -1.19)
	box.call(4.4, 1.35, .05, Shapes.toon("2f6b55"), 0, 1.65, -1.17)
	for b: Array in [[4.56, .08, 0, 2.36], [4.56, .08, 0, .94], [.08, 1.5, -2.24, 1.65], [.08, 1.5, 2.24, 1.65]]:
		box.call(b[0], b[1], .09, frame, b[2], b[3], -1.16)
	for i in 5:
		box.call(.5 - .06 * (i % 3), .02, .01, Shapes.toon("e8f3ea", false), -1.5 + .1 * (i % 2), 2.05 - i * .17, -1.135)
	Shapes.add(self, Shapes.arc(.17, .012, TAU), chalk, Vector3(1.45, 1.8, -1.135))
	for i in 8:
		var a := i * PI / 4
		box.call(.012, .09, .01, chalk, 1.45 + sin(a) * .27, 1.8 + cos(a) * .27, -1.135).rotation.z = -a
	# The sun comes in through the windows on the left.
	box.call(.1, .9, 9, wall, -4.2, .45, 2.8)
	box.call(.1, .6, 9, wall, -4.2, 2.9, 2.8)
	for i in 5:
		box.call(.12, 1.8, .35, wall, -4.2, 1.75, -1.1 + i * 1.95)
		if i < 4:
			box.call(.05, 1.8, .05, frame, -4.2, 1.75, -.12 + i * 1.95)
			box.call(.05, .05, 1.6, frame, -4.2, 1.9, -.12 + i * 1.95)
	box.call(.1, 3.2, 9, wall, 4.2, 1.6, 2.8)
	for x: float in [-2.6, -1.05, 1.05, 2.6]:
		for z: float in [1.75, 3.2, 4.65]:
			var g := Node3D.new()
			g.position = Vector3(x, 0, z)
			add_child(g)
			box.call(.68, .04, .46, top, 0, .7, 0, g)
			box.call(.6, .12, .4, wood, 0, .62, 0, g)
			box.call(.4, .03, .38, top, 0, .42, .52, g)
			box.call(.4, .26, .025, top, 0, .74, .71, g)
			for a: float in [-1, 1]:
				box.call(.025, .66, .025, steel, a * .3, .33, .19, g)
				box.call(.025, .66, .025, steel, a * .3, .33, -.19, g)
				box.call(.022, .42, .022, steel, a * .18, .21, .36, g)
				box.call(.022, .85, .022, steel, a * .18, .425, .7, g)
	var books := ["d9534f", "4f86d9", "57b38a"]
	for i in 3:
		box.call(.2, .03, .27, Shapes.toon(books[i]), -1.05, .735 + i * .03, 1.72).rotation.y = i * .16
	add_child(girl)
	add_child(cam)
	add_child(sun)
	add_child(rim)
	sun.look_at_from_position(Vector3(-7, 5.2, 3.6), Vector3(0, .8, .8))
	sun.shadow_enabled = true
	sun.directional_shadow_max_distance = 12
	sun.shadow_normal_bias = 1.0
	sun.light_volumetric_fog_energy = 5
	rim.look_at_from_position(Vector3(3, 2.5, -1), Vector3.ZERO)
	rim.light_color = Color("9fc4ff")
	rim.light_volumetric_fog_energy = 0
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color("bfe3f5")
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color("dcd3cb")
	env.glow_enabled = true
	env.glow_intensity = .35
	env.glow_bloom = .04
	env.volumetric_fog_enabled = true
	env.volumetric_fog_density = .03
	env.volumetric_fog_anisotropy = .55
	env.volumetric_fog_albedo = Color("fff0d8")
	env.volumetric_fog_length = 14
	env.volumetric_fog_ambient_inject = 0
	env.volumetric_fog_temporal_reprojection_enabled = false # A frame must not depend on the one before.
	cam.environment = env
	cam.attributes = CameraAttributesPractical.new()
	cam.attributes.dof_blur_far_distance = 2.1
	cam.attributes.dof_blur_far_transition = 1.2
	cam.attributes.dof_blur_amount = .09

func _shot(mm: float, from: Vector3, to: Vector3) -> void:
	cam.fov = rad_to_deg(2 * atan(36 * 9 / 16.0 / 2 / mm))
	cam.position = from
	cam.basis = Basis.looking_at(to - from)

## Everything on screen depends on the time alone, so any frame can be drawn first.
func at(frame: int) -> void:
	var t := frame / 24.0
	var e := Shapes.ease_in_out
	var go := clampf(t / cue.arrive, 0, 1)
	var d := DIST * (go * 1.1111 if go < .8 else 1 - pow((1 - go) / .2, 2) * .1111)
	var moving: float = 1 - e.call(t, cue.arrive - .35, cue.arrive + .15)
	var phase := d / .84 * TAU
	var turned: float = e.call(t, cue.arrive - .25, cue.arrive + .45)
	var wave := Shapes.during(t, cue.wave[0], cue.wave[1], .35, .4)
	var turn: float = e.call(t, cue.turn, cue.turn + .38)
	var shock: float = e.call(t, cue.turn + .22, cue.turn + .5) * (1 - .45 * e.call(t, cue.speak + .9, cue.speak + 1.5))
	var said := frame - roundi(cue.speak * 24)
	var talk := loudness[said] if said >= 0 and said < loudness.size() else 0.0
	var swing := sin(phase) * .17 * moving
	var wag := sin((t - cue.wave[0]) * TAU * 2.1)
	var breath := sin(t * 2.1)
	var blink := 0.0
	for b: float in [.9, 2.65, 4.3, 6.75, 8.9, 9.05]:
		blink = maxf(blink, 1 - absf(t - b) / .085)
	var hop := shock * sin(PI * clampf((t - cue.turn - .2) / .35, 0, 1)) * .03
	girl.pose({pos = Vector3(FROM + d, 0, .35), yaw = lerpf(PI / 2, .12, turned), bob = -.04 * moving * (.5 + .5 * cos(phase * 2)) - .006 + hop,
		lean = .05 * moving - .07 * shock, twist = sin(phase) * .11 * moving + .12 * turn, breath = breath,
		head = Vector3(.01 * breath - .03 * shock + .05 * wave, .06 * wag * wave + .72 * turn, -.09 * wave + .05 * wag * wave + .05 * e.call(t, 8.6, 9.2)),
		hand_l = Vector3(.215, -.07 + absf(swing) * .25, .045 + swing).lerp(Vector3(.41 + .08 * wag, .6, .13), wave).lerp(Vector3(.12, .17, .2), shock * .9),
		hand_r = Vector3(-.215, -.07 + absf(swing) * .25, .045 - swing).lerp(Vector3(-.11, .14, .21), shock * .75), palm = wave, feet = Shapes.walk(d, DIST, turned),
		face = {smile = clampf(.35 + .65 * wave, 0, 1) * (1 - shock), surprise = shock * (1 - .7 * clampf(talk * 2, 0, 1)), mouth = maxf(talk, .35 * wave), blink = clampf(blink, 0, 1),
			eye = Vector2(.75 * e.call(t, cue.voice + .12, cue.voice + .25) * (1 - .55 * turn), .1 * shock)}})
	if t < cue.medium:
		var k: float = e.call(t, 0, 3)
		_shot(32, Vector3(1.9 - .5 * k, 1.62, 4.3 - .45 * k), Vector3(-1.1 + .75 * k, 1.02, .2))
	elif t < cue.close:
		var k: float = e.call(t, 2.7, 6.3)
		_shot(45, Vector3(.35 - .1 * k, 1.36, 3.1 - .35 * k), Vector3(-.04, 1.24, .35))
	else:
		var k: float = e.call(t, cue.close, 10)
		_shot(70, Vector3(.62 - .1 * k, 1.44, 2 - .42 * k), Vector3(-.02, 1.4, .38))
	cam.attributes.dof_blur_far_enabled = t >= cue.close
	var mood: float = e.call(t, cue.close - .1, 8.6)
	sun.light_color = Color("ffe2b0").lerp(Color("ffb478"), mood)
	sun.light_energy = (3.1 - .5 * mood) / PI
	env.ambient_light_energy = (1.75 - .55 * mood) / PI
	rim.light_energy = 1.6 * mood / PI
	rim.visible = mood > 0
