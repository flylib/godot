@tool
class_name Actor
extends Node3D
## A person made only of code. `pose` puts the whole body into one position.

const DOWN := Vector3.DOWN
const R := 0.215
var hips := Node3D.new()
var chest := Node3D.new()
var head := Node3D.new()
var parts := {}
var _eyes: Array[Node3D] = []
var _eye_base: Array[Basis] = []
var _iris: Array[Node3D] = []
var _brows: Array[Node3D] = []
var _mouth: Node3D
var _mouth_base: Basis
var _smile: Node3D
var _face: PackedVector3Array

func _init(look: Dictionary) -> void:
	var skin := Shapes.toon(look.skin)
	var hair := Shapes.toon(look.hair)
	var shirt := Shapes.toon(look.shirt)
	var skirt := Shapes.toon(look.skirt)
	var tie := Shapes.toon(look.tie)
	var dark := Shapes.toon("3a2430", false)
	var ball := Shapes.ball()
	add_child(hips)
	hips.add_child(chest)
	chest.add_child(head)
	# Clothes
	Shapes.add(hips, Shapes.lathe([Vector2(.1, -.05), Vector2(.235, -.27), Vector2(.245, -.27), Vector2(.19, -.12), Vector2(.135, 0), Vector2(.125, .06)]), skirt)
	for i in 16:
		var a := i / 16.0 * TAU
		Shapes.add(hips, Shapes.box(.012, .24, .02), skirt, Vector3(sin(a) * .197, -.135, cos(a) * .197)).rotation = Vector3(-.43, a, 0)
	Shapes.add(chest, Shapes.lathe([Vector2(0, -.02), Vector2(.128, 0), Vector2(.125, .1), Vector2(.15, .24), Vector2(.145, .33), Vector2(.1, .385), Vector2(.05, .4), Vector2(0, .4)]), shirt, Vector3.ZERO, Vector3(1, 1, .78))
	Shapes.add(chest, Shapes.lathe([Vector2(.14, .32), Vector2(.1, .37), Vector2(.155, .27), Vector2(.15, .33), Vector2(.105, .392), Vector2(.062, .405)]), skirt, Vector3(0, .004, 0), Vector3(1.03, 1, .84))
	for s: int in [-1, 1]:
		Shapes.add(chest, Shapes.cone(.034, .13), tie, Vector3(s * .026, .2, .126)).rotation.z = s * .3
	Shapes.add(chest, ball, tie, Vector3(0, .268, .122), Vector3(.026, .022, .018))
	Shapes.add(chest, Shapes.limb(.042, .05, .06), skin, Vector3(0, .46, 0))
	# Head: a ball with a chin
	head.position.y = .66
	var skull := Shapes.ball(func(q: Vector3) -> Vector3:
		var low := q.y < 0
		var k := 1 - .33 * pow(-q.y, 2.1) if low else 1.0
		return Vector3(q.x * k * .97, q.y * (1.06 if low else 1.02), q.z * (1 - .25 * q.y * q.y if low else 1.0) * .95) * R)
	Shapes.add(head, skull, skin)
	_face = skull.get_faces()
	for s: int in [-1, 1]:
		var e := Node3D.new()
		_on_face(e, s * .083, -.02, -.006)
		_eyes.append(e)
		_eye_base.append(e.basis)
		Shapes.add(e, ball, Shapes.toon("ffffff"), Vector3.ZERO, Vector3(.043, .058, .013))
		var i := Node3D.new()
		e.add_child(i)
		_iris.append(i)
		Shapes.add(i, ball, Shapes.toon(look.iris, false), Vector3(0, -.002, .007), Vector3(.031, .046, .01))
		Shapes.add(i, ball, dark, Vector3(0, 0, .0125), Vector3(.018, .028, .007))
		var shine := StandardMaterial3D.new()
		shine.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		Shapes.add(i, ball, shine, Vector3(.011, .02, .018), Vector3(.01, .012, .004))
		Shapes.add(e, Shapes.arc(.047, .0062, PI * .8), dark, Vector3(0, .008, .006), Vector3(1, 1.12, 1)).rotation.z = PI * .1
		var b := MeshInstance3D.new()
		b.mesh = Shapes.limb(.0065, .0065, .055)
		b.material_override = hair
		b.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		var brow := Node3D.new()
		brow.add_child(b)
		b.rotation.z = PI / 2
		b.position.x = -.0275
		_on_face(brow, s * .083, .075, .004)
		_brows.append(brow)
		var c := Shapes.add(Node3D.new(), ball, Shapes.toon("ffb3a8", false), Vector3.ZERO, Vector3(.026, .012, .003))
		_on_face(c.get_parent(), s * .115, -.092, 0)
		Shapes.add(head, ball, skin, Vector3(s * .205, -.03, -.01), Vector3(.022, .042, .03))
	var nose := Node3D.new()
	Shapes.add(nose, Shapes.cone(.008, .02, 8), skin)
	_on_face(nose, 0, -.066, .003)
	_mouth = Node3D.new()
	Shapes.add(_mouth, ball, Shapes.toon("9c3038", false))
	_on_face(_mouth, 0, -.122, 0)
	_mouth_base = _mouth.basis
	_smile = Node3D.new()
	Shapes.add(_smile, Shapes.arc(.034, .0045, PI * .8), dark).rotation.z = PI * 1.1
	_on_face(_smile, 0, -.104, .002)
	# Hair: a cap, a bob at the back, bangs, a bow
	Shapes.add(head, Shapes.grid(func(u: float, v: float) -> Vector3: return Vector3(sin(v * PI / 2) * sin(u * TAU), cos(v * PI / 2), sin(v * PI / 2) * cos(u * TAU)) * R * 1.09, 40, 16), hair, Vector3(0, .012, -.016)).rotation.x = -.42
	Shapes.add(head, ball, hair, Vector3(0, -.035, -.066), Vector3(.222, .235, .17))
	for i in 9:
		var a := (i - 4) / 4.0
		Shapes.add(head, ball, hair, Vector3(a * .165, .112 - .018 * absf(a) - .016 * (i % 2), .172 - .105 * a * a), Vector3(.034, .078, .022)).rotation = Vector3(-.22, a * .85, a * .28)
	for s: int in [-1, 1]:
		Shapes.add(head, ball, hair, Vector3(s * .198, -.07, .045), Vector3(.026, .165, .05)).rotation.z = s * .05
		Shapes.add(head, Shapes.cone(.04, .085), tie, Vector3(.15 + s * .038, .185, .03)).rotation.z = s * PI / 2 - .5
	# Limbs: every part goes straight from one joint to the next
	for s: String in ["L", "R"]:
		parts["arm" + s] = Shapes.add(self, Shapes.limb(.05, .043, .215), shirt)
		parts["fore" + s] = Shapes.add(self, Shapes.limb(.034, .026, .2), skin)
		parts["thigh" + s] = Shapes.add(self, Shapes.limb(.062, .046, .34), skin)
		parts["shin" + s] = Shapes.add(self, Shapes.limb(.046, .032, .34), skirt)
		var h := Shapes.add(self, ball, skin)
		parts["hand" + s] = h
		for i in 4:
			Shapes.add(h, Shapes.limb(.24, .24, .9), skin, Vector3((i - 1.5) * .52, -.7 - .12 * (1 if i % 3 else 0), 0), Vector3(1, 1, 1.7))
		var out := -1.0 if s == "L" else 1.0
		Shapes.add(h, Shapes.limb(.25, .25, .6), skin, Vector3(out * .95, -.05, 0), Vector3(1, 1, 1.7)).rotation.z = out * .6
		parts["foot" + s] = Shapes.add(self, Shapes.ball(func(q: Vector3) -> Vector3: return (q + Vector3(0, 0, .35)) * Vector3(.046, .04, .092)), Shapes.toon("4a2f27"))

## Puts `o` on the skin at x, y of the face.
func _on_face(o: Node3D, x: float, y: float, lift: float) -> void:
	for i in range(0, _face.size(), 3):
		var hit: Variant = Geometry3D.ray_intersects_triangle(Vector3(x, y, 1), Vector3.FORWARD, _face[i], _face[i + 1], _face[i + 2])
		if hit == null or hit.z < 0:
			continue
		var n := (_face[i + 1] - _face[i]).cross(_face[i + 2] - _face[i]).normalized()
		n *= signf(n.z)
		o.transform = Transform3D(Basis(Quaternion(Vector3.BACK, n.lerp(Vector3.BACK, .35).normalized())), hit + n * lift)
		break
	head.add_child(o)

func _place(part: String, a: Vector3, b: Vector3) -> void:
	parts[part].transform = Transform3D(Basis(Quaternion(DOWN, (b - a).normalized())), a)

## Hands are in the space of the chest, feet in that of the actor. Left is +x: the actor faces +z.
func pose(o: Dictionary) -> void:
	position = o.pos
	rotation = Vector3(0, o.yaw, 0)
	hips.transform = Transform3D(Basis(Vector3.UP, -o.twist * .5), Vector3(0, .755 + o.bob, 0))
	chest.transform = Transform3D(Basis(Vector3.RIGHT, o.lean) * Basis(Vector3.UP, o.twist * 1.5) * Basis.from_scale(Vector3(1, 1 + .012 * o.breath, 1 + .02 * o.breath)), Vector3(0, .02, 0))
	head.rotation = Vector3(o.head.x - o.lean, o.head.y, o.head.z)
	var body := hips.transform * chest.transform
	for i in 2:
		var s := "R" if i else "L"
		var k := -1 if i else 1
		var shoulder := body * Vector3(k * .155, .325, 0)
		var arm := Shapes.reach(shoulder, body * (o.hand_r if i else o.hand_l), .215, .2, Vector3(k * .9, -.5, -.6))
		_place("arm" + s, shoulder, arm[0])
		_place("fore" + s, arm[0], arm[1])
		var d := (arm[1] - arm[0]).normalized()
		parts["hand" + s].transform = Transform3D(Basis(Quaternion(DOWN, d)) * Basis(Vector3.UP, k * 1.4 * (1 - o.palm)) * Basis.from_scale(Vector3(.038, .055, .02)), arm[1] + d * .035)
		var hip := hips.transform * Vector3(k * .072, -.03, 0)
		var leg := Shapes.reach(hip, o.feet[i][0] + Vector3(0, .055, 0), .34, .34, Vector3.BACK)
		_place("thigh" + s, hip, leg[0])
		_place("shin" + s, leg[0], leg[1])
		parts["foot" + s].transform = Transform3D(Basis(Vector3.RIGHT, o.feet[i][1]), leg[1] + Vector3(0, -.02, 0))
	var f: Dictionary = o.face
	for i in 2:
		var w: float = 1 + .2 * f.surprise
		_eyes[i].basis = _eye_base[i] * Basis.from_scale(Vector3(w, maxf(.07, (1 - f.blink) * w * (1 - .12 * f.smile)), 1))
		_iris[i].scale = Vector3(1 - .22 * f.surprise, 1 - .22 * f.surprise, 1)
		_iris[i].position = Vector3(f.eye.x * .013, f.eye.y * .012, 0)
		_brows[i].position.y = .075 + .028 * f.surprise + .006 * f.smile
	var m := maxf(f.mouth, f.surprise * .62)
	_mouth.basis = _mouth_base * Basis.from_scale(Vector3(.012 + (.02 * f.smile if m > .05 else 0.0) + .012 * m, maxf(.0005, .034 * m), .006 * minf(1, m * 8) + .0005))
	_smile.visible = m <= .08
