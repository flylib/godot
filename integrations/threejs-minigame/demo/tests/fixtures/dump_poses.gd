extends SceneTree
## Plays each animation of res://scenes/showcase.tscn in Godot and records world positions, as the reference for the runtime.
## Usage: godot --headless --path <project> --script <this> -- <output.json>

# [player, animation, node to measure, lite_id of it or of its ancestor, name below that id, point in local space]
const CASES := [
	["BotLeft/AnimationPlayer", "Nod", "BotLeft/Skeleton/HeadSlot/Hat", "bot_left", "Hat", Vector3(0.2, 0.1, 0.2)],
	["BotLeft/AnimationPlayer", "Idle", "BotLeft/Skeleton/HeadSlot/Hat", "bot_left", "Hat", Vector3(0.2, 0.1, 0.2)],
	["BotRight/AnimationPlayer", "Nod", "BotRight/Skeleton/HeadSlot/Hat", "bot_right", "Hat", Vector3(0.2, 0.1, 0.2)],
	["Props", "spin", "Coin_01", "coin", "", Vector3(0.3, 0, 0)],
	["Props", "short_loop", "Lift", "lift", "", Vector3(0.1, 0, 0)],
	["Props", "extra/bounce", "Lift", "lift", "", Vector3(0.1, 0.1, 0)],
	["Props", "steps", "Lift", "lift", "", Vector3(0.1, 0.1, 0)],
]

func _init() -> void:
	_run.call_deferred()

func _run() -> void:
	var result: Array[Dictionary] = []
	for case in CASES:
		var scene: Node = load("res://scenes/showcase.tscn").instantiate()
		get_root().add_child(scene)
		var player: AnimationPlayer = scene.get_node(case[0])
		player.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
		for other in scene.find_children("*", "AnimationPlayer", true, false):
			other.stop()
		player.play(case[1])
		var length := player.get_animation(case[1]).length
		var node: Node3D = scene.find_child(case[2], true, false) if not "/" in case[2] else _find(scene, case[2])
		var time := 0.0
		for fraction: float in [0.1, 0.45, 0.7, 0.9, 1.3, 1.85, 2.6]:
			while time < fraction * length - 0.0001:
				var step := minf(1.0 / 60.0, fraction * length - time)
				player.advance(step)
				time += step
			await process_frame # Bone attachments follow on the next frame.
			var world: Vector3 = node.global_transform * case[5]
			var slug := RegEx.create_from_string("[^A-Za-z0-9_-]").sub("%s_%s" % [case[0], case[1]], "_", true)
			result.append({"clip": "clip_" + slug, "time": time, "target": case[3], "child": case[4],
				"local": [case[5].x, case[5].y, case[5].z], "world": [world.x, world.y, world.z]})
		scene.free()
	# Switching animations: what only the first one moved stays where it was.
	var scene: Node = load("res://scenes/showcase.tscn").instantiate()
	get_root().add_child(scene)
	var player: AnimationPlayer = scene.get_node("Props")
	player.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
	player.play("spin")
	for i in 42:
		player.advance(1.0 / 60.0)
	player.play("extra/bounce")
	for i in 18:
		player.advance(1.0 / 60.0)
	await process_frame
	var edge: Vector3 = scene.get_node("Coin_01").global_transform * Vector3(0.3, 0, 0)
	result.append({"after": {"clip": "clip_Props_spin", "time": 0.7}, "clip": "clip_Props_extra_bounce", "time": 0.3, "target": "coin",
		"child": "", "local": [0.3, 0, 0], "world": [edge.x, edge.y, edge.z]})
	scene.free()
	var file := FileAccess.open(OS.get_cmdline_user_args()[0], FileAccess.WRITE)
	file.store_string(JSON.stringify(result))
	file.close()
	quit()

func _find(scene: Node, path: String) -> Node3D:
	var parts := path.split("/")
	return scene.get_node(parts[0]).find_child(parts[-1], true, false)
