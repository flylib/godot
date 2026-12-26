@tool
class_name Street
extends Node2D
## Part 2, in flat 2D: a walk under cherry trees. Drawn with polygons; same walk and arm code as in 3D.

const M := 340.0 # Pixels per metre
const DIST := 3.36
var cue := {arrive = 3.4, look = 3.6, speak = 4.3}
var loudness: PackedFloat32Array
var _t := 0.0
var _layer := Transform2D()

func at(frame: int) -> void:
	_t = frame / 24.0
	queue_redraw()

static func _rnd(i: float) -> float:
	return fposmod(sin(i * 127.1 + 3.7) * 43758.5453, 1.0)

func _p(x: float, y: float) -> Vector2:
	return Vector2(x, -y) * M

## A closed smooth line through the points.
func _blob(points: Array, color: Color, xf := Transform2D()) -> void:
	var out := PackedVector2Array()
	var n := points.size()
	for i in n:
		for k in 8:
			out.append(xf * (points[i] as Vector2).cubic_interpolate(points[(i + 1) % n], points[(i + n - 1) % n], points[(i + 2) % n], k / 8.0))
	draw_colored_polygon(out, color)

func _oval(c: Vector2, r: Vector2, color: Color, turn := 0.0) -> void:
	var out := PackedVector2Array()
	for i in 40:
		out.append(c + (Vector2.from_angle(i / 40.0 * TAU) * r).rotated(turn))
	draw_colored_polygon(out, color)

## A rounded bar that can be thicker at one end.
func _limb(a: Vector2, b: Vector2, ra: float, rb: float, color: Color) -> void:
	var out := PackedVector2Array()
	var w := (b - a).angle()
	for i in 13:
		out.append(a + Vector2.from_angle(w + PI / 2 + i / 12.0 * PI) * ra * M)
	for i in 13:
		out.append(b + Vector2.from_angle(w - PI / 2 + i / 12.0 * PI) * rb * M)
	draw_colored_polygon(out, color)

## Farther layers move less when the camera moves.
func _use(depth: float, cam: Vector2, zoom: float) -> void:
	var z := lerpf(1, zoom, clampf(depth, .3, 1.6))
	_layer = Transform2D(0, Vector2(z, z), 0, Vector2(960 - cam.x * depth * z * M, 540 + (cam.y * M) * z))
	draw_set_transform_matrix(_layer)

func _tree(x: float, size: float, tones: Array, seed_: float) -> void:
	var sway := sin(_t * 1.1 + seed_) * .025
	draw_colored_polygon(PackedVector2Array([_p(x - .11 * size, 0), _p(x - .05 * size, .9 * size), _p(x - .28 * size, 1.5 * size), _p(x - .2 * size, 1.52 * size), _p(x, 1.15 * size), _p(x + .24 * size, 1.6 * size), _p(x + .31 * size, 1.56 * size), _p(x + .06 * size, .9 * size), _p(x + .12 * size, 0)]), Color("6d4a4f"))
	for layer in 3:
		for i in 13:
			var a := _rnd(seed_ * 31 + i + layer * 50) * TAU
			var r := sqrt(_rnd(seed_ * 17 + i + layer * 90))
			_oval(_p(x + cos(a) * r * .95 * size + sway * (layer + 1), (2.2 + sin(a) * r * .42 + layer * .09) * size), Vector2.ONE * (.36 - .06 * layer) * size * M, tones[layer])

func _draw() -> void:
	var t := _t
	var e := Shapes.ease_in_out
	var go := clampf(t / cue.arrive, 0, 1)
	var d := DIST * (go * 1.1111 if go < .8 else 1 - pow((1 - go) / .2, 2) * .1111)
	var moving: float = 1 - e.call(t, cue.arrive - .4, cue.arrive + .1)
	var look: float = e.call(t, cue.look, cue.look + .5)
	var push: float = e.call(t, 3.2, 5.6)
	var zoom := 1 + .75 * push
	var cam := Vector2(d + .45 - .12 * push, 1.12 + .22 * push)
	# Sky, sun, clouds
	draw_set_transform_matrix(Transform2D())
	draw_polygon(PackedVector2Array([Vector2.ZERO, Vector2(1920, 0), Vector2(1920, 1080), Vector2(0, 1080)]), PackedColorArray([Color("7fc4ea"), Color("8fcbea"), Color("ffe9d6"), Color("ffe3cc")]))
	for i in 5:
		draw_circle(Vector2(1430, 270), 90 + i * 60 * (1 + .03 * sin(t * 2)), Color(1, .97, .82, .9 if i == 0 else .16 - .03 * i), true, -1, true)
	for i in 4:
		var c := Vector2(fposmod(260 + i * 560 + t * 14 - cam.x * 14, 2300) - 190, 170 + 90 * _rnd(i + 5))
		for k in 5:
			_oval(c + Vector2((k - 2) * 62, -18 * sin(k * PI / 4) * 1.6), Vector2(74, 40 + 16 * sin(k * PI / 4)), Color(1, 1, 1, .75))
	# Hills, town
	_use(.12, cam, zoom)
	for h: Array in [[.95, "b9c9e6", 1.3, .0], [.62, "a9c6c4", 1.9, 2.0]]:
		var hill := PackedVector2Array([_p(-6, -.3)])
		for i in 41:
			var x := -6 + i * .3
			hill.append(_p(x, h[0] + .16 * sin(x * h[2] + h[3]) + .07 * sin(x * 3.7 + h[3])))
		hill.append(_p(6, -.3))
		draw_colored_polygon(hill, Color(h[1]))
	_use(.3, cam, zoom)
	for i in 16:
		var x := -4 + i * .56
		var h := .45 + .5 * _rnd(i)
		var c := Color("d9c7cf").lerp(Color("c5b6cc"), _rnd(i + 40))
		draw_rect(Rect2(_p(x, h), Vector2(.46, h + .1) * M), c)
		draw_colored_polygon(PackedVector2Array([_p(x - .04, h), _p(x + .23, h + .16), _p(x + .5, h)]), c.darkened(.14))
		for k in 4:
			draw_rect(Rect2(_p(x + .08 + .19 * (k % 2), h - .1 - .17 * int(k / 2.0)), Vector2(.09, .1) * M), Color("fff1cf"))
	# Trees, wall, path
	_use(.62, cam, zoom)
	for i in 7:
		_tree(-2.9 + i * 1.75, .8, [Color("e5a3bd"), Color("efb7cb"), Color("f7cbd9")], i + 1)
	draw_rect(Rect2(_p(-6, .3), Vector2(16, .5) * M), Color("cfd8c4"))
	_use(1, cam, zoom)
	for i in 5:
		_tree(-1.5 + i * 2.75, 1.2, [Color("ef9fbd"), Color("f8bccf"), Color("ffd8e4")], i + 11)
	draw_rect(Rect2(_p(-5, .06), Vector2(15, 2) * M), Color("a9cf95"))
	draw_rect(Rect2(_p(-5, .0), Vector2(15, 2) * M), Color("f1dcc3"))
	draw_rect(Rect2(_p(-5, -.2), Vector2(15, 2) * M), Color("e6cbae"))
	for i in 60:
		_oval(_p(-3 + 10 * _rnd(i), -.02 - .3 * _rnd(i + 99)), Vector2(9, 4), Color("f9b9cd"), _rnd(i + 7) * 3)
	_girl(t, d, moving, look)
	# Petals: each one's path is a function of time
	for i in 46:
		var depth := .7 + .7 * _rnd(i + 300)
		_use(depth, cam, zoom)
		var y := 3.0 - fposmod(t * (.34 + .2 * _rnd(i)) + 3.3 * _rnd(i + 60), 3.3)
		var x := -2 + 8.5 * _rnd(i + 120) - .25 * t + .16 * sin(t * 1.7 + i)
		_oval(_p(x * depth, y), Vector2(10, 5.5) * depth, Color("ffc4d6") if i % 3 else Color("fff0f4"), t * 2.2 + i)
	_use(1.7, cam, zoom)
	for i in 34:
		var x := -3 + i * .42
		draw_colored_polygon(PackedVector2Array([_p(x - .05, -.75), _p(x + .06 * sin(t * 1.6 + i), -.36 + .1 * _rnd(i)), _p(x + .05, -.75)]), Color("7fb27a") if i % 2 else Color("93c28a"))
	draw_set_transform_matrix(Transform2D())

func _girl(t: float, d: float, moving: float, look: float) -> void:
	var skin := Color("ffdcc6")
	var skin2 := Color("f2c3ab")
	var navy := Color("2f4a7d")
	var navy2 := Color("263c68")
	var hair := Color("4b3142")
	var hair2 := Color("5f4154")
	var phase := d / .84 * TAU
	var wind := sin(t * 2.3) * .5 + sin(t * 3.7) * .25
	var bob := -.04 * moving * (.5 + .5 * cos(phase * 2)) + .004 * sin(t * 2.1)
	var lean := .045 * moving - .05 * look
	var hip := Vector3(0, .735 + bob, 0)
	var neck := hip + Vector3(sin(lean), cos(lean), 0) * .42
	var to2 := func(v: Vector3) -> Vector2: return _p(d + v.x, v.y)
	# The 3D walk goes along z; here that is x.
	var legs := []
	for f: Array in Shapes.walk(d, DIST, 1 - moving):
		var foot := Vector3(f[0].z + (1 - moving) * (.05 if f[0].x > 0 else -.05), f[0].y + .055, 0)
		var leg := Shapes.reach(hip, foot, .34, .34, Vector3.RIGHT)
		legs.append([leg[0], leg[1], f[1]])
	var swing := sin(phase) * .2 * moving
	var arms := []
	for s: float in [-1, 1]:
		var shoulder := neck + Vector3(-.005, -.075, 0)
		var hand := shoulder + Vector3(s * swing + .03, -.375 + absf(swing) * .12, 0)
		if s > 0: # The near hand reaches out for a petal.
			hand = hand.lerp(shoulder + Vector3(.29, .06 + .012 * sin(t * 2.1), 0), look)
		arms.append([shoulder] + Array(Shapes.reach(shoulder, hand, .215, .2, Vector3(-1, -.4, 0))))
	var draw_arm := func(a: Array, sleeve: Color, tone: Color) -> void:
		_limb(to2.call(a[1]), to2.call(a[2]), .033, .025, tone)
		_limb(to2.call(a[0]), to2.call(a[1]), .05, .046, sleeve)
		var w: Vector2 = (to2.call(a[2]) - to2.call(a[1])).normalized()
		_oval(to2.call(a[2]) + w * .035 * M, Vector2(.045, .03) * M, tone, w.angle())
	var draw_leg := func(l: Array, tone: Color, sock: Color) -> void:
		_limb(to2.call(hip), to2.call(l[0]), .062, .046, tone)
		_limb(to2.call(l[0]), to2.call(l[1]), .046, .032, sock)
		_oval(to2.call(l[1]) + Vector2(.032, .018).rotated(l[2]) * M, Vector2(.085, .036) * M, Color("4a2f27"), l[2])
	draw_arm.call(arms[0], Color("d3d9e6"), skin2)
	draw_leg.call(legs[1], skin2, navy2)
	draw_leg.call(legs[0], skin, navy)
	# Head: it turns up around the neck
	var head := Transform2D(-.24 * look + .02 * sin(phase * 2) * moving, to2.call(neck + Vector3(.015, .235, 0))) * Transform2D(0, Vector2(M, -M) * .232, 0, Vector2.ZERO)
	_blob([Vector2(-.2, 1.1), Vector2(.45, .95), Vector2(.35, .1), Vector2(.05, -.75), Vector2(-.35 - .1 * wind, -1.22), Vector2(-.95 - .16 * wind, -1.12), Vector2(-1.13 - .05 * wind, -.45), Vector2(-1.1, .35), Vector2(-.8, .88)], Color("3c2635"), head)
	_limb(to2.call(neck + Vector3(0, .07, 0)), to2.call(neck + Vector3(0, -.03, 0)), .043, .05, skin2)
	# Skirt and blouse
	var hem := .03 * wind + .05 * swing
	var skirt := PackedVector2Array([to2.call(hip + Vector3(-.108, .06, 0)), to2.call(hip + Vector3(.108, .06, 0)), to2.call(hip + Vector3(.225 + hem * .4, -.24, 0)), to2.call(hip + Vector3(-.225 - .02 + hem, -.25, 0))])
	draw_colored_polygon(skirt, navy)
	for i in 5:
		var k := (i + 1) / 6.0
		draw_line(skirt[0].lerp(skirt[1], k), skirt[3].lerp(skirt[2], k), navy2, 4, true)
	_blob([to2.call(neck + Vector3(-.075, -.012, 0)), to2.call(neck + Vector3(.07, -.012, 0)), to2.call(neck + Vector3(.125, -.12, 0)), to2.call(hip + Vector3(.118, .16, 0)), to2.call(hip + Vector3(.11, .045, 0)), to2.call(hip + Vector3(-.11, .045, 0)), to2.call(hip + Vector3(-.112, .16, 0)), to2.call(neck + Vector3(-.125, -.12, 0))], Color("fdfbf8"))
	draw_colored_polygon(PackedVector2Array([to2.call(neck + Vector3(-.085, .005, 0)), to2.call(neck + Vector3(.06, .008, 0)), to2.call(neck + Vector3(.105, -.13, 0)), to2.call(neck + Vector3(-.02, -.085, 0)), to2.call(neck + Vector3(-.15, -.12, 0))]), navy)
	for s: float in [-1, 1]:
		draw_colored_polygon(PackedVector2Array([to2.call(neck + Vector3(.085, -.125, 0)), to2.call(neck + Vector3(.085 + s * .05 + .012 * wind, -.235, 0)), to2.call(neck + Vector3(.085 + s * .008 + .012 * wind, -.225, 0))]), Color("e2474b"))
	_oval(to2.call(neck + Vector3(.085, -.128, 0)), Vector2(.022, .018) * M, Color("c93a40"))
	# Face, seen from the side
	_blob([Vector2(-.55, .75), Vector2(0, .95), Vector2(.55, .82), Vector2(.84, .42), Vector2(.86, .12), Vector2(.98, -.1), Vector2(.86, -.24), Vector2(.8, -.5), Vector2(.55, -.8), Vector2(.25, -.9), Vector2(-.25, -.62), Vector2(-.6, -.2)], skin, head)
	var said := roundi((t - cue.speak) * 24)
	var talk := loudness[said] if said >= 0 and said < loudness.size() else 0.0
	var blink := 0.0
	for b: float in [1.2, 2.9, 5.55]:
		blink = maxf(blink, 1 - absf(t - b) / .085)
	draw_set_transform_matrix(_layer * head)
	var dark := Color("3a2430")
	if blink > .6:
		draw_arc(Vector2(.5, .06), .17, PI * 1.15, PI * 1.85, 16, dark, .05, true)
	else:
		_oval(Vector2(.5, -.03), Vector2(.15, .26), Color.WHITE)
		_oval(Vector2(.54, -.03 + .05 * look), Vector2(.105, .21), Color("4a7fb5"))
		_oval(Vector2(.55, -.03 + .05 * look), Vector2(.06, .13), dark)
		_oval(Vector2(.58, .08 + .05 * look), Vector2(.04, .055), Color.WHITE)
		draw_arc(Vector2(.5, -.02), .235, PI * .16, PI * .84, 20, dark, .065, true)
	draw_line(Vector2(.36, .4 + .05 * look), Vector2(.66, .43 + .05 * look), hair, .045, true)
	_oval(Vector2(.4, -.42), Vector2(.13, .07), Color("ffb3a8"))
	if talk > .08:
		_oval(Vector2(.68, -.5), Vector2(.07 + .03 * talk, .04 + .11 * talk), Color("9c3038"))
	else:
		draw_arc(Vector2(.66, -.42), .11, PI * 1.15, PI * 1.75, 12, dark, .035, true)
	_oval(Vector2(-.16, -.08), Vector2(.11, .17), skin2)
	# Hair in front
	_blob([Vector2(-1.0, .15), Vector2(-.86, .82), Vector2(-.15, 1.16), Vector2(.55, 1.02), Vector2(.9, .58), Vector2(.86, .34), Vector2(.7, .5), Vector2(.55, .24), Vector2(.38, .5), Vector2(.2, .18), Vector2(.02, .42), Vector2(-.03, -.3), Vector2(-.12 - .04 * wind, -.86), Vector2(-.34 - .07 * wind, -1.0), Vector2(-.6, -.75), Vector2(-.8, -.3)], hair)
	_blob([Vector2(-.7, .62), Vector2(-.1, .93), Vector2(.42, .84), Vector2(.4, .74), Vector2(-.1, .8), Vector2(-.62, .5)], hair2)
	for s: float in [-1, 1]:
		draw_colored_polygon(PackedVector2Array([Vector2(-.42, .98), Vector2(-.42 + s * .34, 1.24 - .05 * s), Vector2(-.42 + s * .36, .84 - .05 * s)]), Color("e2474b"))
	_oval(Vector2(-.42, .98), Vector2(.08, .09), Color("c93a40"))
	draw_set_transform_matrix(_layer)
	draw_arm.call(arms[1], Color("eef1f7"), skin)
