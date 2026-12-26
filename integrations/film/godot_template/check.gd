extends RefCounted
## Facts about the film that can be measured. Run: godot --path . -- --check

static func run(film: Film) -> Dictionary:
	var room := film.room
	var nodes := room.find_children("*", "Node3D", true, false)
	var state := func(n: int) -> int:
		room.at(n)
		var all := []
		for o: Node3D in nodes:
			all.append(o.global_transform)
		return hash([all, room.cam.fov, room.sun.light_energy, room.sun.light_color])
	var first := range(Film.PART1).map(state)
	var same := true
	for i in Film.PART1:
		var n := (i * 97 + 13) % Film.PART1
		same = same and state.call(n) == first[n]
	var slide := 0.0
	var before := []
	for n in 52:
		room.at(n)
		var now := []
		for f: Array in Shapes.walk(room.girl.position.x - Classroom.FROM, Classroom.DIST, 0):
			now.append(f[2])
		var feet := [room.girl.parts.footL.global_position, room.girl.parts.footR.global_position]
		for i in 2:
			if before and before[0][i] and now[i]:
				slide = maxf(slide, Vector2(feet[i].x - before[1][i].x, feet[i].z - before[1][i].z).length() * 1000)
		before = [now, feet]
	room.cue.wave[0] += .5
	var later := range(Film.PART1).filter(func(n: int) -> bool: return state.call(n) != first[n])
	room.cue.wave[0] -= .5
	var triangles := 0
	var meshes := room.find_children("*", "MeshInstance3D", true, false)
	for m: MeshInstance3D in meshes:
		triangles += int(m.mesh.get_faces().size() / 3.0)
	var head := {}
	for n: int in [40, 100, 140, 200]:
		room.at(n)
		var q := room.cam.unproject_position(room.girl.head.global_position)
		head[n] = [snappedf(q.x, .01), snappedf(q.y, .01)]
	return {same_in_any_order = same, planted_foot_slide_mm = snappedf(slide, .001), wave_later = [later[0], later[-1], later.size()], meshes = meshes.size(), triangles = triangles, head = head}
