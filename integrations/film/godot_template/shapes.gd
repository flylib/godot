@tool
class_name Shapes
## Meshes, materials and timing curves made in code.

static func ease_in_out(t: float, a: float, b: float) -> float:
	var x := clampf((t - a) / (b - a), 0, 1)
	return x * x * x * (x * (6 * x - 15) + 10)

## 1 between a and b, with soft edges.
static func during(t: float, a: float, b: float, i := 0.3, o := 0.3) -> float:
	return ease_in_out(t, a, a + i) * (1 - ease_in_out(t, b - o, b))

static func toon(html: String, outline := true) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = preload("res://toon.gdshader")
	m.set_shader_parameter("tint", Color(html))
	if outline:
		m.next_pass = ShaderMaterial.new()
		m.next_pass.shader = preload("res://outline.gdshader")
	return m

static func add(parent: Node3D, mesh: Mesh, mat: Material, pos := Vector3.ZERO, size := Vector3.ONE) -> MeshInstance3D:
	var o := MeshInstance3D.new()
	o.mesh = mesh
	o.material_override = mat
	o.position = pos
	o.scale = size
	parent.add_child(o)
	return o

## A smooth surface through f(u, v), with u and v from 0 to 1.
static func grid(f: Callable, nu: int, nv: int) -> ArrayMesh:
	var p: Array[Vector3] = []
	for i in nu + 1:
		for j in nv + 1:
			p.append(snapped(f.call(i / float(nu), j / float(nv)), Vector3.ONE * 0.00001))
	var tris: Array[Vector3] = []
	var volume := 0.0
	for i in nu:
		for j in nv:
			var a := p[i * (nv + 1) + j]
			var b := p[(i + 1) * (nv + 1) + j]
			var c := p[(i + 1) * (nv + 1) + j + 1]
			var d := p[i * (nv + 1) + j + 1]
			for t: Array in [[a, b, c], [a, c, d]]:
				if (t[1] - t[0]).cross(t[2] - t[0]).length_squared() > 1e-16:
					tris.append_array(t)
					volume += t[0].dot(t[1].cross(t[2]))
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for i in range(0, tris.size(), 3): # Godot's front faces are clockwise.
		for k: int in ([0, 2, 1] if volume > 0 else [0, 1, 2]):
			st.add_vertex(tris[i + k])
	st.generate_normals()
	st.index()
	return st.commit()

static func lathe(points: Array, sides := 40) -> ArrayMesh:
	return grid(func(u: float, v: float) -> Vector3:
		var x := v * (points.size() - 1)
		var i := mini(int(x + 0.0001), points.size() - 2)
		var r: Vector2 = points[i].lerp(points[i + 1], x - i)
		return Vector3(sin(u * TAU) * r.x, r.y, cos(u * TAU) * r.x), sides, points.size() - 1)

static func ball(shape := Callable()) -> ArrayMesh:
	return grid(func(u: float, v: float) -> Vector3:
		var q := Vector3(sin(v * PI) * sin(u * TAU), cos(v * PI), sin(v * PI) * cos(u * TAU))
		return shape.call(q) if shape.is_valid() else q, 40, 28)

## From the origin down to `length`, round at both ends.
static func limb(top: float, bottom: float, length: float) -> ArrayMesh:
	var p: Array = []
	for k in 7:
		p.append(Vector2(top * sin(k / 6.0 * PI / 2), top * cos(k / 6.0 * PI / 2)))
	for k in 7:
		p.append(Vector2(bottom * cos(k / 6.0 * PI / 2), -length - bottom * sin(k / 6.0 * PI / 2)))
	return lathe(p, 20)

static func arc(radius: float, thick: float, angle: float) -> ArrayMesh:
	return grid(func(u: float, v: float) -> Vector3:
		var r := radius + thick * cos(v * TAU)
		return Vector3(cos(u * angle) * r, sin(u * angle) * r, thick * sin(v * TAU)), 24, 8)

static func cone(radius: float, height: float, sides := 4) -> CylinderMesh:
	var m := CylinderMesh.new()
	m.top_radius = 0
	m.bottom_radius = radius
	m.height = height
	m.radial_segments = sides
	return m

static func box(x: float, y: float, z: float) -> BoxMesh:
	var m := BoxMesh.new()
	m.size = Vector3(x, y, z)
	return m

## Two-bone IK: returns the joint, bent towards `pole`, and the end.
static func reach(a: Vector3, b: Vector3, l1: float, l2: float, pole: Vector3) -> Array[Vector3]:
	var dir := (b - a).normalized()
	var d := clampf((b - a).length(), 0.05, (l1 + l2) * 0.999)
	var x := (l1 * l1 - l2 * l2 + d * d) / (2 * d)
	var up := (pole - dir * pole.dot(dir)).normalized()
	return [a + dir * x + up * sqrt(maxf(0, l1 * l1 - x * x)), a + dir * d]

## Feet after walking d of `total` metres: [position, pitch, planted] for each. A planted foot does not slide.
static func walk(d: float, total: float, rest: float, step := 0.42) -> Array:
	var out := []
	for i in 2:
		var p := d / (2 * step) + i * 0.5
		var n := floorf(p)
		var f := p - n
		var plant := func(k: float) -> float: return clampf((k - i * 0.5 + 0.25) * 2 * step, 0, total)
		var at: float = plant.call(n)
		var lift := 0.0
		var pitch := 0.0
		if f > 0.5:
			var x := (f - 0.5) * 2
			at = lerpf(at, plant.call(n + 1), x * x * (3 - 2 * x))
			lift = sin(PI * x) * 0.075
			pitch = sin(TAU * x) * 0.35
		out.append([Vector3(-0.07 if i else 0.07, lift * (1 - rest) + sin(PI * rest) * 0.02, (at - d) * (1 - rest)), pitch * (1 - rest), f <= 0.5])
	return out
