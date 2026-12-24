extends SceneTree
## Writes res://models/bot.glb: a skinned, animated character with a rigid part on a bone, like a Blender export.

func _init() -> void:
	var root := Node3D.new()
	root.name = "Bot"
	var skeleton := Skeleton3D.new()
	skeleton.name = "Skeleton"
	_add(root, skeleton, root)
	skeleton.add_bone("base")
	skeleton.add_bone("head")
	skeleton.set_bone_parent(1, 0)
	skeleton.set_bone_rest(1, Transform3D(Basis(), Vector3(0, 0.6, 0)))
	skeleton.reset_bone_poses()
	var arrays := BoxMesh.new().get_mesh_arrays()
	var bones := PackedInt32Array()
	var weights := PackedFloat32Array()
	for i in arrays[Mesh.ARRAY_VERTEX].size():
		var top: bool = arrays[Mesh.ARRAY_VERTEX][i].y > 0
		arrays[Mesh.ARRAY_VERTEX][i] = arrays[Mesh.ARRAY_VERTEX][i] * Vector3(0.6, 1.2, 0.6) + Vector3(0, 0.6, 0)
		bones.append_array([1 if top else 0, 0, 0, 0])
		weights.append_array([1.0, 0.0, 0.0, 0.0])
	arrays[Mesh.ARRAY_BONES] = bones
	arrays[Mesh.ARRAY_WEIGHTS] = weights
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	mesh.surface_set_material(0, _material("Skin", Color(0.9, 0.5, 0.2)))
	var body := MeshInstance3D.new()
	body.name = "Body"
	body.mesh = mesh
	_add(skeleton, body, root)
	body.skin = skeleton.create_skin_from_rest_transforms()
	body.skeleton = NodePath("..")
	var attachment := BoneAttachment3D.new()
	attachment.name = "HeadSlot"
	attachment.bone_name = "head"
	_add(skeleton, attachment, root)
	var hat := MeshInstance3D.new()
	hat.name = "Hat"
	hat.mesh = BoxMesh.new()
	hat.mesh.size = Vector3(0.4, 0.3, 0.4)
	hat.mesh.material = _material("Hat", Color(0.2, 0.3, 0.9))
	hat.position = Vector3(0, 0.75, 0)
	_add(attachment, hat, root)
	var library := AnimationLibrary.new()
	library.add_animation("Nod", _tilt(1.0, [0.0, 0.5, 1.0], [0.0, 0.6, 0.0], Vector3.RIGHT))
	library.add_animation("Idle-loop", _tilt(2.0, [0.0, 1.0, 2.0], [-0.1, 0.1, -0.1], Vector3.BACK))
	var player := AnimationPlayer.new()
	player.name = "AnimationPlayer"
	_add(root, player, root)
	player.add_animation_library("", library)
	DirAccess.make_dir_absolute("res://models")
	var document := GLTFDocument.new()
	var state := GLTFState.new()
	var ok := document.append_from_scene(root, state) == OK and document.write_to_filesystem(state, "res://models/bot.glb") == OK
	root.free()
	quit(0 if ok else 1)

func _add(parent: Node, child: Node, owner: Node) -> void:
	parent.add_child(child)
	child.owner = owner

func _material(name: String, color: Color) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.resource_name = name
	material.albedo_color = color
	return material

func _tilt(length: float, times: Array, angles: Array, axis: Vector3) -> Animation:
	var animation := Animation.new()
	animation.length = length
	var track := animation.add_track(Animation.TYPE_ROTATION_3D)
	animation.track_set_path(track, "Skeleton:head")
	for i in times.size():
		animation.rotation_track_insert_key(track, times[i], Quaternion(axis, angles[i]))
	return animation
