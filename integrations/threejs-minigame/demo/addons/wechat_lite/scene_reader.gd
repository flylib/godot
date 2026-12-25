@tool
extends RefCounted
## Checks a saved scene and prepares an off-tree copy for glTF export.
## Everything glTF or the runtime would silently drop or change is either corrected on the copy or reported.
## This is a compatibility check, not a sandbox: only export projects you trust.

const UiReader = preload("res://addons/wechat_lite/ui_reader.gd")
const INTERACTION_SCRIPT := "res://addons/wechat_lite/lite_interaction.gd"
const NODE_TYPES := ["Node3D", "MeshInstance3D", "Skeleton3D", "BoneAttachment3D", "Camera3D", "DirectionalLight3D", "OmniLight3D", "SpotLight3D", "AnimationPlayer", "WorldEnvironment"]
const MESH_TYPES := ["ArrayMesh", "BoxMesh", "SphereMesh", "CapsuleMesh", "CylinderMesh", "PlaneMesh", "QuadMesh", "PrismMesh", "TorusMesh"]
const MATERIAL_PROPERTIES := ["resource_local_to_scene", "resource_path", "resource_name", "resource_scene_unique_id", "script", "albedo_color", "metallic", "roughness", "emission", "emission_enabled", "emission_energy_multiplier", "transparency", "alpha_scissor_threshold", "cull_mode", "shading_mode", "vertex_color_use_as_albedo"]
## Without textures or shadows these change nothing visible.
const MATERIAL_IGNORED := ["texture_", "uv1_", "uv2_", "depth_draw_mode", "disable_receive_shadows", "emission_operator", "emission_on_uv2", "metallic_texture_channel", "roughness_texture_channel"]
## Values that only matter while "<feature>_enabled" is on; the switch itself is still checked.
const MATERIAL_FEATURES := ["clearcoat", "rim", "anisotropy", "ao", "heightmap", "subsurf_scatter", "backlight", "refraction", "detail", "normal", "bent_normal", "proximity_fade", "distance_fade", "stencil", "grow"]
const TRANSFORM_VALUES := ["position", "rotation", "rotation_degrees", "quaternion", "scale", "transform"]
const ENVIRONMENT_IGNORED := ["glow_enabled", "fog_enabled", "volumetric_fog_enabled", "ssao_enabled", "ssil_enabled", "ssr_enabled", "sdfgi_enabled", "adjustment_enabled", "tonemap_mode"]
const LOOP_NAMES := {Animation.LOOP_NONE: "none", Animation.LOOP_LINEAR: "linear", Animation.LOOP_PINGPONG: "pingpong"}
const BAKE_FPS := 30.0
## Keep in sync with runtime/src/contract.ts.
const MAX_NODES := 4096

var root: Node
var issues := PackedStringArray()
var warnings := PackedStringArray()
var hidden_warnings := PackedStringArray() ## Only of interest without game code, which can show the nodes.
## What the exporter needs, and what the GLB must contain when read back.
var camera_id := ""
var nodes: Array[Dictionary] = [] ## Every node that game code can find, by its path in Godot.
var background := Color.BLACK
var ambient := {"color": Color.BLACK, "energy": 0.0}
var clips: Array[Dictionary] = []
var interactions: Array[Dictionary] = []
var ui_size := Vector2.ZERO
var ui_nodes: Array[Dictionary] = []
var expected := {"meshes": 0, "skinned": 0, "cameras": 0, "lights": 0}

var _hidden: Array[Node] = []
var _ui: Array[Node] = [] ## Canvas layers and controls, without those inside others.
var _cameras: Array[Camera3D] = []
var _environments: Array[WorldEnvironment] = []
var _players: Array[AnimationPlayer] = []
var _interaction_nodes: Array[Node] = []
var _used_names: Dictionary = {}
var _materials: Dictionary = {}
var _new_material := StandardMaterial3D.new() # ClassDB has no defaults for properties that are only sometimes shown.

func read(path: String) -> void:
	_check_files(path, {})
	if not issues.is_empty():
		return
	# Export what is on disk, not unsaved edits cached by the editor.
	var packed := ResourceLoader.load(path, "PackedScene", ResourceLoader.CACHE_MODE_IGNORE) as PackedScene
	if packed == null or not packed.can_instantiate():
		issues.append("The scene cannot be loaded; open it in the editor and fix missing resources.")
		return
	if not _check_state(packed.get_state(), ""):
		return
	root = packed.instantiate(PackedScene.GEN_EDIT_STATE_DISABLED)
	if root == null:
		issues.append("The scene cannot be instantiated.")
		return
	if root.get_class() != "Node3D":
		issues.append("%s: the root node must be a Node3D, not %s." % [root.name, root.get_class()])
		return
	_check_node(root)
	_pick_camera()
	_read_environment()
	for player in _players:
		_prepare_player(player)
	for node in _interaction_nodes:
		_read_interaction(node)
	_list_nodes()
	_check_manual_ids()
	_read_ui()
	if not issues.is_empty():
		return
	# Only the exported copy loses these; the user's scene is untouched.
	for node: Node in _interaction_nodes + _environments + _ui:
		if is_instance_valid(node):
			node.get_parent().remove_child(node)
			node.free()

## Godot loads a scene even if files it uses are gone, with empty materials and meshes in their place.
func _check_files(path: String, visited: Dictionary) -> void:
	visited[path] = true
	for dependency in ResourceLoader.get_dependencies(path):
		# Either a path, or "uid::type::path", where the path is used if the UID is unknown.
		var file := dependency
		if "::" in dependency:
			var uid := ResourceUID.text_to_id(dependency.get_slice("::", 0))
			file = ResourceUID.get_id_path(uid) if ResourceUID.has_id(uid) else dependency.get_slice("::", 2)
		if visited.has(file):
			continue
		if ResourceLoader.exists(file):
			_check_files(file, visited)
		else:
			visited[file] = true
			issues.append("%s: the file %s is missing." % [path, file])

func free_scene() -> void:
	if root != null:
		root.free()
		root = null

func _issue(node: Node, message: String) -> void:
	issues.append("%s: %s" % [_path(node), message])

func _path(node: Node) -> String:
	return String(root.name) if node == root else String(root.get_path_to(node))

## Scripts and signals are found before instantiating. Returns false if instantiating could run user code.
func _check_state(state: SceneState, prefix: String) -> bool:
	var safe := true
	var base := state.get_base_scene_state()
	if base != null:
		safe = _check_state(base, prefix)
	for i in state.get_connection_count():
		var source := _join(prefix, state.get_connection_source(i))
		var hint := " Use game.ui(\"%s\").onTap() in the game code." % source if state.get_connection_signal(i) in [&"pressed", &"button_down", &"button_up"] else ""
		issues.append("%s: signal connection \"%s\" is not supported.%s" % [source, state.get_connection_signal(i), hint])
	for i in state.get_node_count():
		var path := _join(prefix, state.get_node_path(i))
		var instance := state.get_node_instance(i)
		if instance != null:
			safe = _check_state(instance.get_state(), path) and safe
		for k in state.get_node_property_count(i):
			var script: Variant = state.get_node_property_value(i, k)
			if state.get_node_property_name(i, k) != &"script" or not script is Script or script.resource_path in [INTERACTION_SCRIPT, UiReader.SAFE_AREA_SCRIPT]:
				continue
			var is_ui := ClassDB.is_parent_class(state.get_node_type(i), &"Control") or ClassDB.is_parent_class(state.get_node_type(i), &"CanvasLayer")
			issues.append("%s: script %s is not supported. %s" % [path, script.resource_path.get_file(), "Use game.ui(\"%s\") in the game code." % path if is_ui else "Use a LiteInteraction child node for tap actions."])
			safe = safe and script is GDScript and not script.is_tool()
	return safe

static func _join(prefix: String, path: NodePath) -> String:
	var name := String(path).trim_prefix("./")
	return name if prefix.is_empty() or prefix == "." else (prefix if name == "." else prefix + "/" + name)

func _check_node(node: Node, hidden := false) -> void:
	var script: Script = node.get_script()
	if script != null and script.resource_path == INTERACTION_SCRIPT:
		_interaction_nodes.append(node)
		if node.get_child_count() > 0:
			_issue(node, "a LiteInteraction cannot have children.")
		return
	if node is Control or node is CanvasLayer:
		_ui.append(node)
		return
	var kind := node.get_class()
	if kind not in NODE_TYPES:
		_issue(node, "node type %s is not supported." % kind)
	elif node is Node3D and (hidden or not node.visible):
		if node == root:
			_issue(node, "the root node is hidden, so there is nothing to show.")
			return
		# scene.json tells the runtime what is hidden; glTF needs an extension for it, which three.js does not know.
		if not node.visible:
			hidden_warnings.append("%s: hidden. It is exported, but stays hidden until game code shows it." % _path(node))
			node.visible = true
		# These two are not nodes in glTF, so hide what is below them.
		hidden = node is Skeleton3D or node is BoneAttachment3D
		if not hidden:
			_hidden.append(node)
	if node is Node3D and node.top_level:
		_issue(node, "Top Level is not supported.")
	if node is MeshInstance3D:
		_check_mesh(node)
	elif node is Skeleton3D:
		# GLTFDocument drops the skeleton node itself and keeps only its bones.
		if not node.transform.is_equal_approx(Transform3D.IDENTITY):
			_issue(node, "a Skeleton3D must have an identity transform; move its parent instead.")
	elif node is BoneAttachment3D:
		if not node.get_parent() is Skeleton3D or node.use_external_skeleton or node.override_pose:
			_issue(node, "only plain BoneAttachment3D children of a Skeleton3D are supported.")
	elif node is Camera3D:
		_check_camera(node)
	elif node is Light3D:
		_check_light(node)
	elif node is AnimationPlayer:
		_players.append(node)
	elif node is WorldEnvironment:
		_environments.append(node)
		if node.get_child_count() > 0:
			_issue(node, "a WorldEnvironment cannot have children.")
	for child in node.get_children():
		_check_node(child, hidden)

func _check_mesh(node: MeshInstance3D) -> void:
	var mesh := node.mesh
	if mesh == null or mesh.get_surface_count() == 0:
		return
	expected["meshes"] += 1
	if node.skin != null and node.get_node_or_null(node.skeleton) is Skeleton3D:
		expected["skinned"] += 1
	if mesh.get_class() not in MESH_TYPES:
		_issue(node, "mesh type %s is not supported." % mesh.get_class())
		return
	if mesh is ArrayMesh and mesh.get_blend_shape_count() > 0:
		_issue(node, "blend shapes are not supported.")
	if node.material_overlay != null or node.transparency > 0.0 or node.visibility_range_begin > 0.0 or node.visibility_range_end > 0.0:
		_issue(node, "material overlay, instance transparency and visibility range are not supported.")
	for i in mesh.get_surface_count():
		var format: int = mesh.surface_get_format(i) if mesh is ArrayMesh else 0
		if format & Mesh.ARRAY_FLAG_USE_8_BONE_WEIGHTS:
			_issue(node, "surface %d uses 8 bone weights per vertex; the runtime supports 4." % i)
		var material := node.get_active_material(i)
		if material == null:
			node.set_surface_override_material(i, _default_material())
		else:
			_check_material(node, i, material, bool(format & Mesh.ARRAY_FORMAT_COLOR))
			if material is StandardMaterial3D and material.emission_enabled:
				var fixed := _fix_emission(material)
				if node.material_override != null:
					node.material_override = fixed
				else:
					node.set_surface_override_material(i, fixed)

func _check_material(node: MeshInstance3D, surface: int, material: Material, has_colors: bool) -> void:
	var label := "material %d%s" % [surface, "" if material.resource_name.is_empty() else " \"%s\"" % material.resource_name]
	if material.get_class() != "StandardMaterial3D":
		_issue(node, "%s is a %s; only StandardMaterial3D is supported." % [label, material.get_class()])
		return
	var textures := PackedStringArray()
	var changed := PackedStringArray()
	for property in material.get_property_list():
		var name: String = property["name"]
		if not property["usage"] & PROPERTY_USAGE_STORAGE or name in MATERIAL_PROPERTIES or name.begins_with("metadata/"):
			continue
		var value: Variant = material.get(name)
		if value is Texture2D:
			textures.append(name)
		elif value != _new_material.get(name) and not _is_inert(material, name):
			changed.append(name)
	if not textures.is_empty():
		_issue(node, "%s uses textures, which are not supported yet: %s." % [label, ", ".join(textures)])
	if not changed.is_empty():
		_issue(node, "%s uses unsupported settings: %s." % [label, ", ".join(changed)])
	if material.transparency not in [BaseMaterial3D.TRANSPARENCY_DISABLED, BaseMaterial3D.TRANSPARENCY_ALPHA, BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR, BaseMaterial3D.TRANSPARENCY_ALPHA_DEPTH_PRE_PASS]:
		_issue(node, "%s uses an unsupported transparency mode." % label)
	if material.cull_mode == BaseMaterial3D.CULL_FRONT:
		_issue(node, "%s uses front-face culling, which is not supported." % label)
	if material.shading_mode == BaseMaterial3D.SHADING_MODE_PER_VERTEX:
		_issue(node, "%s uses per-vertex shading, which is not supported." % label)
	if has_colors and not material.vertex_color_use_as_albedo:
		_issue(node, "%s ignores the mesh's vertex colors, but the runtime always applies them. Enable Vertex Color > Use as Albedo or remove the colors." % label)

## What Godot draws for a surface without a material. glTF's own default is fully metallic.
func _default_material() -> StandardMaterial3D:
	if not _materials.has(null):
		var material := StandardMaterial3D.new()
		# The built-in shader's 0.6 is an sRGB value in the Compatibility renderer and a linear one in the others.
		var gray := Color(0.6, 0.6, 0.6)
		material.albedo_color = gray if _is_compatibility() else gray.linear_to_srgb()
		material.roughness = 0.8
		material.metallic = 0.2
		_materials[null] = material
	return _materials[null]

## GLTFDocument (4.9-dev) converts emission with linear_to_srgb() instead of srgb_to_linear(), so glowing materials
## turn out pale. Pass a color that comes out right. Works on a copy, because materials can be shared resources.
func _fix_emission(source: StandardMaterial3D) -> StandardMaterial3D:
	if not _materials.has(source):
		var energy := source.emission_energy_multiplier
		# Compatibility multiplies by the energy before converting to linear, the other renderers after.
		var linear := (source.emission * energy).srgb_to_linear() if _is_compatibility() else source.emission.srgb_to_linear() * energy
		var strength := maxf(1.0, maxf(linear.r, maxf(linear.g, linear.b)))
		var material: StandardMaterial3D = source.duplicate()
		material.emission = (linear / strength).srgb_to_linear() # Undone by the exporter's linear_to_srgb().
		material.emission_energy_multiplier = strength
		_materials[source] = material
	return _materials[source]

static func _is_compatibility() -> bool:
	return ProjectSettings.get_setting("rendering/renderer/rendering_method") == "gl_compatibility"

static func _is_inert(material: Material, name: String) -> bool:
	for prefix: String in MATERIAL_IGNORED:
		if name.begins_with(prefix):
			return true
	for feature: String in MATERIAL_FEATURES:
		if name.begins_with(feature) and name != feature + "_enabled" and material.get(feature + "_enabled") == false:
			return true
	return false

func _check_camera(camera: Camera3D) -> void:
	expected["cameras"] += 1
	if not _is_hidden(camera):
		_cameras.append(camera)
	if camera.projection != Camera3D.PROJECTION_PERSPECTIVE:
		_issue(camera, "only perspective cameras are supported.")
	if camera.keep_aspect != Camera3D.KEEP_HEIGHT or camera.h_offset != 0.0 or camera.v_offset != 0.0:
		_issue(camera, "Keep Aspect must be Keep Height, and H/V Offset must be 0.")
	if camera.environment != null or camera.attributes != null or camera.compositor != null:
		_issue(camera, "camera environment, attributes and compositor are not supported; use a WorldEnvironment.")

func _check_light(light: Light3D) -> void:
	expected["lights"] += 1
	if light.shadow_enabled:
		_issue(light, "shadows are not supported.")
	if light.light_negative or light.light_projector != null:
		_issue(light, "negative lights and projectors are not supported.")
	if light is DirectionalLight3D:
		if light.sky_mode == DirectionalLight3D.SKY_MODE_SKY_ONLY:
			_issue(light, "a sky-only light is not supported.")
	elif not is_equal_approx(light.get_param(Light3D.PARAM_ATTENUATION), 2.0):
		warnings.append("%s: the runtime always uses inverse-square falloff; set Attenuation to 2 to see the same result in Godot." % _path(light))
	# Godot multiplies light energy by PI when shading, but writes the raw value to glTF.
	light.light_energy *= PI

func _pick_camera() -> void:
	var current: Array[Camera3D] = _cameras.filter(func(c: Camera3D) -> bool: return c.current)
	if _cameras.is_empty():
		issues.append("The scene needs a visible Camera3D.")
	elif _cameras.size() > 1 and current.size() != 1:
		issues.append("The scene has %d cameras; enable Current on exactly one." % _cameras.size())
	else:
		camera_id = _assign_id(_cameras[0] if current.is_empty() else current[0])

func _read_environment() -> void:
	background = ProjectSettings.get_setting("rendering/environment/defaults/default_clear_color", Color(0.3, 0.3, 0.3))
	if _environments.is_empty() or _environments[0].environment == null:
		warnings.append("No WorldEnvironment, so there is no ambient light and unlit sides are black, as in a running Godot game.")
		return
	if _environments.size() > 1:
		_issue(_environments[1], "only one WorldEnvironment is supported.")
	var node := _environments[0]
	var environment := node.environment
	if environment.background_mode == Environment.BG_COLOR:
		background = environment.background_color
	elif environment.background_mode != Environment.BG_CLEAR_COLOR:
		_issue(node, "the background must be Clear Color or Custom Color.")
	match environment.ambient_light_source:
		Environment.AMBIENT_SOURCE_COLOR:
			ambient = {"color": environment.ambient_light_color, "energy": environment.ambient_light_energy}
		Environment.AMBIENT_SOURCE_BG:
			ambient = {"color": background, "energy": environment.background_energy_multiplier}
		Environment.AMBIENT_SOURCE_SKY:
			_issue(node, "ambient light from the sky is not supported; set Ambient Light > Source to Color.")
	background = (background.srgb_to_linear() * environment.background_energy_multiplier).linear_to_srgb()
	var ignored := PackedStringArray()
	for name: String in ENVIRONMENT_IGNORED:
		if environment.get(name):
			ignored.append(name)
	if not ignored.is_empty():
		warnings.append("%s: ignored environment settings: %s." % [_path(node), ", ".join(ignored)])

## Gives every animation a scene-wide unique name and tracks that glTF can represent faithfully.
func _prepare_player(player: AnimationPlayer) -> void:
	if not is_equal_approx(player.speed_scale, 1.0):
		_issue(player, "Speed Scale must be 1.")
	var animation_root := player.get_node_or_null(player.root_node)
	if animation_root == null:
		_issue(player, "the Root Node does not exist.")
		return
	var library := AnimationLibrary.new()
	var player_id := _unique_name(_path(player), "player")
	for source: StringName in player.get_animation_list():
		if String(source).get_file() == "RESET":
			continue
		if player.animation_get_next(source) != &"":
			_issue(player, "animation \"%s\": Next animations are not supported." % source)
		var animation: Animation = player.get_animation(source).duplicate()
		var channels := _prepare_tracks(player, source, animation_root, animation)
		if channels == 0:
			warnings.append("%s: animation \"%s\" has nothing to export and was skipped." % [_path(player), source])
			continue
		var clip_name := _unique_name("%s_%s" % [_path(player), source], "clip")
		library.add_animation(clip_name, animation)
		clips.append({"id": clip_name, "source": source, "node": player, "path": _path(player), "player": player_id, "channels": channels,
			"loop": LOOP_NAMES[animation.loop_mode], "autoplay": player.autoplay == String(source)})
	player.autoplay = ""
	for name in player.get_animation_library_list():
		player.remove_animation_library(name)
	player.add_animation_library(&"", library)

## Returns the number of glTF channels the animation must produce.
func _prepare_tracks(player: AnimationPlayer, source: StringName, animation_root: Node, animation: Animation) -> int:
	var channels: Dictionary = {}
	for i in range(animation.get_track_count() - 1, -1, -1):
		if not animation.track_is_enabled(i) or animation.track_get_key_count(i) == 0:
			animation.remove_track(i)
			continue
		var path := animation.track_get_path(i)
		var problem := ""
		var node := animation_root.get_node_or_null(NodePath(path.get_concatenated_names()))
		var property := String(path.get_concatenated_subnames())
		var type := animation.track_get_type(i)
		if not node is Node3D:
			problem = "the target is missing or is not a Node3D"
		elif type == Animation.TYPE_VALUE:
			if property not in TRANSFORM_VALUES:
				problem = "only position, rotation and scale can be animated"
			elif node is Skeleton3D:
				problem = "a Skeleton3D cannot be animated itself, only its bones"
		elif type not in [Animation.TYPE_POSITION_3D, Animation.TYPE_ROTATION_3D, Animation.TYPE_SCALE_3D]:
			problem = "only position, rotation and scale tracks are supported"
		elif node is Skeleton3D and (property.is_empty() or node.find_bone(property) == -1):
			problem = "the bone does not exist"
		elif animation.track_is_compressed(i):
			problem = "compressed tracks are not supported; turn off compression in the import settings"
		if not problem.is_empty():
			_issue(player, "animation \"%s\", track \"%s\": %s." % [source, path, problem])
			continue
		if type == Animation.TYPE_VALUE and animation.value_track_get_update_mode(i) == Animation.UPDATE_DISCRETE:
			animation.track_set_interpolation_type(i, Animation.INTERPOLATION_NEAREST)
		if type == Animation.TYPE_VALUE and property.begins_with("rotation"):
			i = _bake_rotation(animation, i, node, NodePath(path.get_concatenated_names()), property == "rotation_degrees")
			type = Animation.TYPE_ROTATION_3D
		_fit_to_length(animation, i)
		var channel: String = property if type == Animation.TYPE_VALUE else ["position", "rotation", "scale"][type - Animation.TYPE_POSITION_3D]
		channel = {"quaternion": "rotation"}.get(channel, channel)
		var bone := property if node is Skeleton3D else ""
		for name: String in (["position", "rotation", "scale"] if channel == "transform" else [channel]):
			channels["%s:%s:%s" % [node.get_instance_id(), bone, name]] = true
	return channels.size()

## Euler angles interpolate per axis in Godot, but glTF only has quaternions: a 0 to 360 degree spin would not move.
static func _bake_rotation(animation: Animation, track: int, node: Node3D, path: NodePath, degrees: bool) -> int:
	var times: Array[float] = []
	var stepped := animation.track_get_interpolation_type(track) == Animation.INTERPOLATION_NEAREST
	if stepped:
		for key in animation.track_get_key_count(track):
			times.append(animation.track_get_key_time(track, key))
	else:
		var steps := maxi(1, ceili(animation.length * BAKE_FPS))
		for step in steps + 1:
			times.append(animation.length * step / steps)
	var baked := animation.add_track(Animation.TYPE_ROTATION_3D)
	animation.track_set_path(baked, path)
	animation.track_set_interpolation_type(baked, Animation.INTERPOLATION_NEAREST if stepped else Animation.INTERPOLATION_LINEAR)
	for time in times:
		var euler: Vector3 = animation.value_track_interpolate(track, time)
		if degrees:
			euler *= PI / 180.0
		animation.rotation_track_insert_key(baked, time, Basis.from_euler(euler, node.rotation_order).get_rotation_quaternion())
	animation.remove_track(track)
	return animation.get_track_count() - 1

## The runtime derives a clip's length from its keys and does not blend the last key into the first one.
static func _fit_to_length(animation: Animation, track: int) -> void:
	var values: Dictionary = {}
	for time: float in [0.0, animation.length]:
		match animation.track_get_type(track):
			Animation.TYPE_POSITION_3D: values[time] = animation.position_track_interpolate(track, time)
			Animation.TYPE_ROTATION_3D: values[time] = animation.rotation_track_interpolate(track, time)
			Animation.TYPE_SCALE_3D: values[time] = animation.scale_track_interpolate(track, time)
			_: values[time] = animation.value_track_interpolate(track, time)
	for key in range(animation.track_get_key_count(track) - 1, -1, -1):
		if animation.track_get_key_time(track, key) > animation.length:
			animation.track_remove_key(track, key)
	for time: float in values:
		if animation.track_find_key(track, time, Animation.FIND_MODE_APPROX) == -1:
			animation.track_insert_key(track, time, values[time])

func _read_interaction(node: Node) -> void:
	var target := node.get_parent()
	if target.get_class() not in ["Node3D", "MeshInstance3D"]:
		_issue(node, "a LiteInteraction must be a child of a Node3D or MeshInstance3D, not %s." % target.get_class())
		return
	if not (target is MeshInstance3D or target.find_children("*", "MeshInstance3D", true, false).size() > 0):
		_issue(node, "\"%s\" has no mesh to tap." % target.name)
		return
	var wanted: StringName = node.get("clip")
	var chosen: NodePath = node.get("player")
	var matches := clips.filter(func(c: Dictionary) -> bool: return c["source"] == wanted)
	if not chosen.is_empty():
		var player := node.get_node_or_null(chosen)
		matches = matches.filter(func(c: Dictionary) -> bool: return c["node"] == player)
	else:
		var inside := matches.filter(func(c: Dictionary) -> bool: return target.is_ancestor_of(c["node"]))
		if not inside.is_empty():
			matches = inside
	if matches.size() != 1:
		_issue(node, ("animation \"%s\" was not found." if matches.is_empty() else "several AnimationPlayers have \"%s\"; set Player.") % wanted)
		return
	var id := _assign_id(target)
	if interactions.any(func(i: Dictionary) -> bool: return i["target"] == id):
		_issue(node, "\"%s\" already has a tap interaction." % target.name)
		return
	interactions.append({"event": "tap", "target": id, "clip": matches[0]["id"]})

func _read_ui() -> void:
	var ui := UiReader.new()
	ui.read(root, _ui)
	issues.append_array(ui.issues)
	warnings.append_array(ui.warnings)
	hidden_warnings.append_array(ui.hidden_warnings)
	ui_size = ui.size
	ui_nodes = ui.nodes
	_ui = _ui.filter(func(node: Variant) -> bool: return is_instance_valid(node)) # The controls are gone, canvas layers are not.

func _is_hidden(node: Node) -> bool:
	return _hidden.any(func(h: Node) -> bool: return h == node or h.is_ancestor_of(node))

func _list_nodes(node: Node = root) -> void:
	if node is Node3D and not node is Skeleton3D and not node is BoneAttachment3D:
		nodes.append({"id": _assign_id(node), "path": "." if node == root else _path(node), "visible": node not in _hidden})
		if nodes.size() == MAX_NODES + 1:
			issues.append("The scene has more than %d nodes." % MAX_NODES)
	for child in node.get_children():
		_list_nodes(child)

## Nodes are found by extras.lite_id, because glTF and three.js both rename nodes.
func _assign_id(node: Node) -> String:
	var extras: Variant = node.get_meta("extras", {})
	if not extras is Dictionary:
		_issue(node, "the \"extras\" metadata must be a Dictionary.")
		return ""
	if not extras.has("lite_id"):
		extras = extras.duplicate()
		extras["lite_id"] = _unique_name(_path(node), "node")
		node.set_meta("extras", extras)
	return str(extras["lite_id"])

func _check_manual_ids() -> void:
	var pattern := RegEx.create_from_string("^[a-zA-Z][a-zA-Z0-9_-]{0,127}$")
	var owners: Dictionary = {}
	for node: Node in [root] + root.find_children("*", "Node3D", true, false):
		var extras: Variant = node.get_meta("extras", {})
		if not extras is Dictionary or not extras.has("lite_id"):
			continue
		var id: Variant = extras["lite_id"]
		if not id is String or pattern.search(id) == null:
			_issue(node, "lite_id must start with a letter and use only letters, digits, - and _.")
		elif owners.has(id):
			_issue(node, "lite_id \"%s\" is already used by %s." % [id, _path(owners[id])])
		owners[id] = node

## Same scene, same names: exports stay reproducible.
func _unique_name(path: String, prefix: String) -> String:
	var base := prefix + "_" + RegEx.create_from_string("[^A-Za-z0-9_-]").sub(path, "_", true).left(96)
	var name := base
	var n := 2
	while _used_names.has(name):
		name = "%s_%d" % [base, n]
		n += 1
	_used_names[name] = true
	return name
