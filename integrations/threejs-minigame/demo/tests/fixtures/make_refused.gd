extends SceneTree
## Writes res://scenes/refused.tscn: one node for every kind of content the exporter must refuse.

const Interaction := preload("res://addons/wechat_lite/lite_interaction.gd")
var top := Node3D.new()

func _init() -> void:
	top.name = "Refused"
	_nodes()
	_materials()
	_animations()
	_interactions()
	var packed := PackedScene.new()
	var ok := packed.pack(top) == OK and ResourceSaver.save(packed, "res://scenes/refused.tscn") == OK
	top.free()
	quit(0 if ok else 1)

func _add(name: String, node: Node, parent: Node = top) -> Node:
	node.name = name
	parent.add_child(node)
	node.owner = top
	return node

func _mesh(name: String, mesh: Mesh, material: Material = null, parent: Node = top) -> MeshInstance3D:
	var node: MeshInstance3D = _add(name, MeshInstance3D.new(), parent)
	node.mesh = mesh
	node.material_override = material
	return node

func _nodes() -> void:
	var camera: Camera3D = _add("Cam", Camera3D.new())
	camera.h_offset = 0.5
	camera.attributes = CameraAttributesPractical.new()
	_add("TopLevel", Node3D.new()).top_level = true
	_add("Negative", OmniLight3D.new()).light_negative = true
	_add("SkyLight", DirectionalLight3D.new()).sky_mode = DirectionalLight3D.SKY_MODE_SKY_ONLY
	_add("Environment", WorldEnvironment.new()).environment = Environment.new()
	top.get_node("Environment").environment.background_mode = Environment.BG_SKY
	_add("Child", Node3D.new(), top.get_node("Environment"))
	_add("Environment2", WorldEnvironment.new()).environment = Environment.new()
	var skeleton: Skeleton3D = _add("Skeleton", Skeleton3D.new())
	skeleton.add_bone("bone")
	skeleton.position.x = 1.0
	var attachment: BoneAttachment3D = _add("Attachment", BoneAttachment3D.new(), skeleton)
	attachment.bone_name = "bone"
	attachment.override_pose = true
	_mesh("Ribbon", RibbonTrailMesh.new())

	var arrays := BoxMesh.new().get_mesh_arrays()
	var blend := []
	blend.resize(Mesh.ARRAY_MAX)
	for key in [Mesh.ARRAY_VERTEX, Mesh.ARRAY_NORMAL, Mesh.ARRAY_TANGENT]:
		blend[key] = arrays[key]
	var morph := ArrayMesh.new()
	morph.add_blend_shape("smile")
	morph.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays, [blend])
	_mesh("Morph", morph)
	var count: int = arrays[Mesh.ARRAY_VERTEX].size()
	var bones := PackedInt32Array()
	bones.resize(count * 8)
	var weights := PackedFloat32Array()
	weights.resize(count * 8)
	weights.fill(0.125)
	var skinned := arrays.duplicate()
	skinned[Mesh.ARRAY_BONES] = bones
	skinned[Mesh.ARRAY_WEIGHTS] = weights
	var eight := ArrayMesh.new()
	eight.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, skinned, [], {}, Mesh.ARRAY_FLAG_USE_8_BONE_WEIGHTS)
	_mesh("EightWeights", eight)
	var colors := PackedColorArray()
	colors.resize(count)
	colors.fill(Color.RED)
	var colored_arrays := arrays.duplicate()
	colored_arrays[Mesh.ARRAY_COLOR] = colors
	var colored := ArrayMesh.new()
	colored.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, colored_arrays)
	_mesh("VertexColors", colored, StandardMaterial3D.new())

func _materials() -> void:
	_mesh("Overlay", BoxMesh.new()).material_overlay = StandardMaterial3D.new()
	_mesh("Shader", BoxMesh.new(), ShaderMaterial.new())
	var values := {"Hash": ["transparency", BaseMaterial3D.TRANSPARENCY_ALPHA_HASH], "Front": ["cull_mode", BaseMaterial3D.CULL_FRONT],
		"PerVertex": ["shading_mode", BaseMaterial3D.SHADING_MODE_PER_VERTEX],
		"Rim": ["rim_enabled", true]}
	for name: String in values:
		var material := StandardMaterial3D.new()
		material.set(values[name][0], values[name][1])
		_mesh(name, BoxMesh.new(), material)

func _player(name: String, tracks: Array) -> AnimationPlayer:
	var player: AnimationPlayer = _add(name, AnimationPlayer.new())
	var library := AnimationLibrary.new()
	for track: Array in tracks:
		var animation := Animation.new()
		var index := animation.add_track(track[1])
		animation.track_set_path(index, track[2])
		animation.track_insert_key(index, 0.0, track[3])
		animation.track_insert_key(index, 0.5, track[3])
		library.add_animation(track[0], animation)
	player.add_animation_library("", library)
	return player

func _animations() -> void:
	var position := Animation.TYPE_POSITION_3D
	var player := _player("Player", [
		["good", position, "TopLevel", Vector3.ZERO],
		["color", Animation.TYPE_VALUE, "Negative:light_color", Color.RED],
		["skeleton", Animation.TYPE_VALUE, "Skeleton:position", Vector3.ZERO],
		["bone", position, "Skeleton:tail", Vector3.ZERO],
		["packed", position, "TopLevel", Vector3.ZERO],
	])
	player.speed_scale = 2.0
	player.animation_set_next("good", "color")
	player.get_animation("packed").compress()
	_player("LostRoot", []).root_node = "../Nowhere"

func _interaction(name: String, parent: Node) -> Node:
	var node := _add(name, Node.new(), parent)
	node.set_script(Interaction)
	node.set("clip", &"good")
	return node

func _interactions() -> void:
	_interaction("TapBone", top.get_node("Skeleton"))
	_interaction("TapNothing", top.get_node("TopLevel"))
	_interaction("Tap", top.get_node("Rim"))
	_interaction("TapAgain", top.get_node("Rim"))
	_add("Below", Node.new(), _interaction("TapParent", top.get_node("Hash")))
	top.get_node("Front").set_meta("extras", "text")
	_interaction("TapExtras", top.get_node("Front"))
	top.get_node("Overlay").set_meta("extras", {"lite_id": "1 bad"})
