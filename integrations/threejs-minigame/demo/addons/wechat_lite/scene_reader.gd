@tool
extends RefCounted
## Strict M0 validation. This is not a generic scene importer or sandbox.

const NODE_TYPES := ["Node3D", "MeshInstance3D", "Camera3D", "DirectionalLight3D", "AnimationPlayer"]
const RESOURCE_PROPERTIES := {
	"StandardMaterial3D": ["resource_name", "albedo_color", "metallic", "roughness"],
	"BoxMesh": ["resource_name", "material", "size"],
	"Animation": ["resource_name", "length", "loop_mode", "step"],
	"AnimationLibrary": ["resource_name", "_data"],
}
const TRANSFORM_PROPERTIES := ["transform", "position", "rotation", "rotation_degrees", "scale"]
const NODE_PROPERTIES := {
	"Node3D": ["metadata/extras"],
	"MeshInstance3D": ["mesh"],
	"Camera3D": ["current", "fov", "near", "far", "projection"],
	"DirectionalLight3D": ["light_color", "light_energy"],
	"AnimationPlayer": ["libraries", "root_node", "autoplay"],
}

static func read(path: String) -> Dictionary:
	if not path.begins_with("res://") or not path.ends_with(".tscn") or not FileAccess.file_exists(path):
		return {"error": "Entry must be a saved .tscn inside this project."}
	# M0 explicitly prohibits external resources, script resources and nested scenes.
	# A textual resource whitelist also prevents instantiating an unchecked custom
	# subresource script. Only use this pipeline on locally trusted projects.
	var file := FileAccess.open(path, FileAccess.READ)
	if file == null:
		return {"error": "Unable to read entry scene."}
	var text := file.get_as_text()
	file.close()
	var resource_type := RegEx.new()
	resource_type.compile('^\\[sub_resource type="([^"]+)" ')
	var property_name := RegEx.new()
	property_name.compile("^([a-zA-Z_][a-zA-Z_0-9/]*) = ")
	var track_name := RegEx.new()
	track_name.compile("^tracks/[0-9]+/(type|imported|enabled|path|interp|loop_wrap|keys)$")
	var current_resource := ""
	for raw_line in text.split("\n"):
		var line := raw_line.strip_edges()
		if line.begins_with("[ext_resource") or line.begins_with("[connection") or line.begins_with("script ="):
			return {"error": "M0 prohibits external resources, attached scripts and signal connections."}
		if line.begins_with("[sub_resource"):
			var matched := resource_type.search(line)
			if matched == null or not RESOURCE_PROPERTIES.has(matched.get_string(1)):
				return {"error": "Unsupported M0 subresource declaration: %s" % line}
			current_resource = matched.get_string(1)
		elif line.begins_with("["):
			current_resource = ""
		elif not current_resource.is_empty():
			var prop := property_name.search(line)
			if prop != null:
				var key := prop.get_string(1)
				if key not in RESOURCE_PROPERTIES[current_resource] and (current_resource != "Animation" or track_name.search(key) == null):
					return {"error": "Unsupported M0 %s property: %s" % [current_resource, key]}
	var packed := ResourceLoader.load(path, "PackedScene", ResourceLoader.CACHE_MODE_IGNORE) as PackedScene
	if packed == null or not packed.can_instantiate():
		return {"error": "Not an instantiable scene."}
	var state := packed.get_state()
	if state.get_base_scene_state() != null or state.get_connection_count() != 0:
		return {"error": "Inherited scenes and signal connections are outside M0."}
	for i in state.get_node_count():
		var kind := str(state.get_node_type(i))
		if kind not in NODE_TYPES or state.get_node_instance(i) != null or state.is_node_instance_placeholder(i):
			return {"error": "Unsupported node %s (%s). M0 fails closed." % [state.get_node_path(i), kind]}
		for property_idx in state.get_node_property_count(i):
			var key := str(state.get_node_property_name(i, property_idx))
			if key == "script":
				return {"error": "Attached scripts are not supported."}
			if key not in NODE_PROPERTIES[kind] and (kind == "AnimationPlayer" or key not in TRANSFORM_PROPERTIES):
				return {"error": "Unsupported M0 node property %s.%s." % [state.get_node_path(i), key]}
	var root := packed.instantiate(PackedScene.GEN_EDIT_STATE_DISABLED)
	if root == null:
		return {"error": "Unable to instantiate trusted M0 scene."}
	var error_text := _validate_root(root)
	if not error_text.is_empty():
		root.free()
		return {"error": error_text}
	return {"root": root}

static func _validate_root(root: Node) -> String:
	if root.get_class() != "Node3D":
		return "Root must be a Node3D."
	var queue: Array[Node] = [root]
	var players: Array[AnimationPlayer] = []
	var camera: Camera3D
	var light: DirectionalLight3D
	var target: Node
	var mesh_count := 0
	while not queue.is_empty():
		var node: Node = queue.pop_back()
		if node.get_class() not in NODE_TYPES or node.get_script() != null:
			return "Unsupported node or script: %s" % node.name
		if node is Node3D and not node.visible:
			return "Hidden nodes are not supported in M0."
		if node.has_meta("extras"):
			var extras: Variant = node.get_meta("extras")
			if not extras is Dictionary or extras.size() != 1 or extras.get("lite_id") != "robot" or target != null or node.get_class() != "Node3D":
				return "Exactly one Node3D may have extras={lite_id: robot}."
			target = node
		if node is MeshInstance3D:
			mesh_count += 1
			if not node.mesh is BoxMesh or node.material_override != null or node.get_surface_override_material(0) != null:
				return "M0 only supports BoxMesh with its own StandardMaterial3D."
			var material: Material = node.mesh.material
			if not material is StandardMaterial3D:
				return "Mesh material must be StandardMaterial3D."
			if material.albedo_texture != null or material.normal_texture != null or material.roughness_texture != null or material.metallic_texture != null or material.emission_texture != null:
				return "Texture export is not supported in M0."
		if node is Camera3D:
			if camera != null or str(node.name) != "Cam" or node.projection != Camera3D.PROJECTION_PERSPECTIVE:
				return "Exactly one perspective Camera3D named Cam is required."
			camera = node
		if node is DirectionalLight3D:
			if light != null or node.light_energy <= 0.0 or node.shadow_enabled:
				return "Exactly one positive-energy shadow-free DirectionalLight3D is required."
			light = node
		if node is AnimationPlayer:
			players.append(node)
		for child: Node in node.get_children():
			queue.push_back(child)
	if mesh_count == 0 or target == null or camera == null or light == null or players.size() != 1:
		return "M0 requires a mesh, one robot extras ID, Cam, one directional light and one AnimationPlayer."
	if target == camera or target.is_ancestor_of(camera) or target.is_ancestor_of(light):
		return "Cam and directional light must be outside the robot target subtree."
	var player := players[0]
	var animation_names := player.get_animation_list()
	if animation_names.size() != 1 or animation_names[0] != "Nod":
		return "Missing required clip Nod, or extra/duplicate clips present. M0 requires exactly one Nod."
	var animation := player.get_animation(&"Nod")
	if animation.loop_mode != Animation.LOOP_NONE or animation.get_track_count() == 0 or not player.autoplay.is_empty():
		return "Nod must be a non-looping explicit animation, with tracks and no autoplay."
	var animation_root := player.get_node_or_null(player.root_node)
	if animation_root == null:
		return "Unable to resolve AnimationPlayer root."
	for i in animation.get_track_count():
		var track_path := animation.track_get_path(i)
		if animation.track_get_type(i) == Animation.TYPE_METHOD:
			return "Call Method track is unsupported; M0 never exports executable animation events."
		if animation.track_get_type(i) != Animation.TYPE_ROTATION_3D or animation.track_get_interpolation_type(i) != Animation.INTERPOLATION_LINEAR or not animation.track_is_enabled(i) or animation.track_get_key_count(i) < 2 or track_path.get_subname_count() != 0:
			return "M0 animation tracks must be enabled linear rotation_3d tracks with at least two keys."
		var animated_node := animation_root.get_node_or_null(track_path)
		if not animated_node is Node3D or (animated_node != target and not target.is_ancestor_of(animated_node)):
			return "Nod animates a target outside the robot subtree."
	return ""
