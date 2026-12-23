@tool
extends EditorExportPlatformExtension

const SCENE_OPTION := "scene/entry"
const MODEL_FILE := "assets/robot.glb"
const SCENE_FILE := "scene.json"
const META_ID := "robot"
const CLIP_NAME := "Nod"
const CAMERA_NAME := "Cam"
const MAX_CONTENT_BYTES := 1024 * 1024

const SceneReader = preload("res://addons/wechat_lite/scene_reader.gd")

func _get_name() -> String:
	return "WeChat Lite"

func _get_os_name() -> String:
	return "WeChat Lite"

func _get_logo() -> Texture2D:
	# Initial filesystem scanning initializes plugins before importing SVGs.
	var image := Image.new()
	if image.load_svg_from_string(FileAccess.get_file_as_string("res://addons/wechat_lite/logo.svg")) != OK:
		image = Image.create(32, 32, false, Image.FORMAT_RGBA8)
		image.fill(Color(0.14, 0.48, 0.34))
	return ImageTexture.create_from_image(image)

func _get_platform_features() -> PackedStringArray:
	return ["wechat_lite"]

func _get_preset_features(_preset: EditorExportPreset) -> PackedStringArray:
	return ["wechat_lite"]

func _get_binary_extensions(_preset: EditorExportPreset) -> PackedStringArray:
	return ["zip"]

func _get_export_options() -> Array[Dictionary]:
	return [{
		"name": SCENE_OPTION,
		"type": TYPE_STRING,
		"hint": PROPERTY_HINT_FILE,
		"hint_string": "*.tscn",
		"default_value": "",
	}]

func _entry_path(preset: EditorExportPreset) -> String:
	var entry := str(preset.get(SCENE_OPTION)).strip_edges()
	if entry.is_empty():
		entry = str(ProjectSettings.get_setting("application/run/main_scene", ""))
	return ResourceUID.ensure_path(entry)

func _has_valid_export_configuration(_preset: EditorExportPreset, _debug: bool) -> bool:
	set_config_missing_templates(false)
	return true

func _has_valid_project_configuration(preset: EditorExportPreset) -> bool:
	var entry := _entry_path(preset)
	var valid := entry.begins_with("res://") and entry.ends_with(".tscn") and FileAccess.file_exists(entry)
	if not valid:
		set_config_error("M0 requires a saved local .tscn entry scene.")
	return valid

func _can_export(preset: EditorExportPreset, debug: bool) -> bool:
	return _has_valid_export_configuration(preset, debug) and _has_valid_project_configuration(preset)

func _export_pack(_preset: EditorExportPreset, _debug: bool, _path: String, _flags: int) -> Error:
	return _fail("PCK export is not valid for the lightweight target.")

func _export_zip(_preset: EditorExportPreset, _debug: bool, _path: String, _flags: int) -> Error:
	return _fail("Use Export Project (not the generic Export PCK/ZIP command).")

func _export_pack_patch(_preset: EditorExportPreset, _debug: bool, _path: String, _patches: PackedStringArray, _flags: int) -> Error:
	return _fail("PCK patches are not supported for the lightweight target.")

func _export_zip_patch(_preset: EditorExportPreset, _debug: bool, _path: String, _patches: PackedStringArray, _flags: int) -> Error:
	return _fail("Patch export is not supported for the lightweight target.")

func _export_project(preset: EditorExportPreset, _debug: bool, path: String, _flags: int) -> Error:
	if not path.ends_with(".zip"):
		return _fail("Select a .zip output file.")
	var absolute_path := ProjectSettings.globalize_path(path)
	if not absolute_path.is_absolute_path() or FileAccess.file_exists(absolute_path):
		return _fail("Output ZIP already exists or its path is not absolute. Choose a fresh output file.")
	if not DirAccess.dir_exists_absolute(absolute_path.get_base_dir()):
		return _fail("The output parent directory does not exist.")
	var result: Dictionary = SceneReader.read(_entry_path(preset))
	if not result.get("error", "").is_empty():
		return _fail(result["error"], ERR_INVALID_DATA)
	var root: Node = result["root"]
	# Godot's GLTFDocument copies node metadata/extras into emitted glTF extras.
	# Off-tree instantiation is only used for the trusted, script-free M0 subset.
	var document := GLTFDocument.new()
	var state := GLTFState.new()
	var err := document.append_from_scene(root, state)
	if err != OK:
		root.free()
		return _fail("GLTFDocument.append_from_scene failed: %s" % error_string(err), err)
	var glb := document.generate_buffer(state)
	root.free()
	# Derive the exported node/clip identifiers from emitted GLB, not source names.
	var contract := _make_contract(glb)
	if not contract.get("error", "").is_empty():
		return _fail(contract["error"], ERR_INVALID_DATA)
	var scene_data: PackedByteArray = JSON.stringify(contract["scene"], "\t").to_utf8_buffer()
	var files: Dictionary = {SCENE_FILE: scene_data, MODEL_FILE: glb}
	var manifest_items: Array[Dictionary] = []
	var total_bytes := 0
	for filename: String in files:
		var bytes: PackedByteArray = files[filename]
		var hash := HashingContext.new()
		err = hash.start(HashingContext.HASH_SHA256)
		if err != OK:
			return _fail("Unable to initialize SHA-256.", err)
		err = hash.update(bytes)
		if err != OK:
			return _fail("Unable to hash %s." % filename, err)
		manifest_items.append({"path": filename, "bytes": bytes.size(), "sha256": hash.finish().hex_encode()})
		total_bytes += bytes.size()
	var manifest := JSON.stringify({"schemaVersion": 1, "files": manifest_items}, "\t").to_utf8_buffer()
	total_bytes += manifest.size()
	if total_bytes > MAX_CONTENT_BYTES:
		return _fail("M0 content exceeds 1 MiB uncompressed; simplify the fixture.")
	files["manifest.json"] = manifest

	# Stage only this ZIP, verify the exact files by reading them back, then rename.
	var staged := "%s.tmp-%d-%d" % [absolute_path, OS.get_process_id(), Time.get_ticks_usec()]
	var packer := ZIPPacker.new()
	err = packer.open(staged)
	if err != OK:
		return _fail("Unable to open staged ZIP.", err)
	for filename: String in files:
		err = packer.open_file(filename)
		if err != OK:
			break
		var write_err := packer.write_file(files[filename])
		var close_err := packer.close_file()
		err = write_err if write_err != OK else close_err
		if err != OK:
			break
	var zip_close := packer.close()
	if err == OK:
		err = zip_close
	if err == OK:
		err = _verify_zip(staged, files)
	if err == OK:
		if FileAccess.file_exists(absolute_path):
			err = ERR_ALREADY_EXISTS
		else:
			err = DirAccess.rename_absolute(staged, absolute_path)
	if err != OK:
		if FileAccess.file_exists(staged):
			DirAccess.remove_absolute(staged)
		return _fail("M0 ZIP was not completed: %s" % error_string(err), err)
	add_message(EXPORT_MESSAGE_INFO, "WeChat Lite", "Exported M0 content ZIP (%d uncompressed bytes)." % total_bytes)
	print("WeChat Lite M0 exported: %s" % absolute_path)
	return OK

func _verify_zip(path: String, expected: Dictionary) -> Error:
	var reader := ZIPReader.new()
	var err := reader.open(path)
	if err != OK:
		return err
	var names := reader.get_files()
	var seen: Dictionary = {}
	for filename: String in names:
		# ZIPPacker writes the fixed assets/ directory entry automatically.
		if filename == "assets/":
			continue
		if not expected.has(filename) or seen.has(filename) or reader.read_file(filename) != expected[filename]:
			reader.close()
			push_error("Unexpected, duplicate, or differing ZIP entry: %s" % filename)
			return ERR_INVALID_DATA
		seen[filename] = true
	if seen.size() != expected.size():
		reader.close()
		return ERR_INVALID_DATA
	return reader.close()

func _make_contract(glb: PackedByteArray) -> Dictionary:
	if glb.size() < 20 or glb.decode_u32(0) != 0x46546c67 or glb.decode_u32(4) != 2 or glb.decode_u32(8) != glb.size():
		return {"error": "GLB header is missing or invalid."}
	var chunk_size := glb.decode_u32(12)
	if glb.decode_u32(16) != 0x4e4f534a or chunk_size > glb.size() - 20:
		return {"error": "GLB JSON chunk is missing or invalid."}
	var parsed: Variant = JSON.parse_string(glb.slice(20, 20 + chunk_size).get_string_from_utf8())
	if not parsed is Dictionary:
		return {"error": "Unable to read generated GLB JSON."}
	var data: Dictionary = parsed
	var nodes: Array = data.get("nodes", [])
	var animations: Array = data.get("animations", [])
	if not data.get("images", []).is_empty() or not data.get("textures", []).is_empty():
		return {"error": "M0 requires untextured GLB; texture loading is a separate milestone."}
	for required_extension: String in data.get("extensionsRequired", []):
		if required_extension != "KHR_lights_punctual":
			return {"error": "M0 does not support required glTF extension %s." % required_extension}
	var lights: Array = data.get("extensions", {}).get("KHR_lights_punctual", {}).get("lights", [])
	if lights.size() != 1 or lights[0].get("type") != "directional":
		return {"error": "Expected exactly one directional KHR_lights_punctual light in GLB."}
	var target_index := -1
	var camera_index := -1
	var light_index := -1
	for i in nodes.size():
		var node: Dictionary = nodes[i]
		if node.get("extras", {}).get("lite_id", "") == META_ID:
			if target_index != -1:
				return {"error": "Duplicate lite_id in generated GLB."}
			target_index = i
		if node.has("camera"):
			if camera_index != -1:
				return {"error": "Generated GLB must contain exactly one camera."}
			camera_index = i
		if node.get("extensions", {}).has("KHR_lights_punctual"):
			if light_index != -1 or node["extensions"]["KHR_lights_punctual"].get("light", -1) != 0:
				return {"error": "Invalid or duplicate light node in generated GLB."}
			light_index = i
	if target_index == -1 or camera_index == -1 or light_index == -1:
		return {"error": "Target lite_id, light or camera was lost in glTF export."}
	var target_name: String = nodes[target_index].get("name", "")
	var camera_name: String = nodes[camera_index].get("name", "")
	if target_name.is_empty() or camera_name != CAMERA_NAME:
		return {"error": "Generated GLB requires a named target plus Cam."}
	if _name_count(nodes, target_name) != 1 or _name_count(nodes, camera_name) != 1:
		return {"error": "Exported target/camera names are not unique."}
	if animations.size() != 1 or animations[0].get("name", "") != CLIP_NAME:
		return {"error": "Generated GLB must contain one uniquely named Nod clip."}
	var target_subtree: Dictionary = {}
	var queue: Array[int] = [target_index]
	var interactive_mesh_count := 0
	while not queue.is_empty():
		var index: int = queue.pop_back()
		if index < 0 or index >= nodes.size() or target_subtree.has(index):
			return {"error": "Invalid generated node hierarchy."}
		target_subtree[index] = true
		if nodes[index].has("mesh"):
			interactive_mesh_count += 1
		for child: Variant in nodes[index].get("children", []):
			queue.append(int(child))
	if target_subtree.has(camera_index) or target_subtree.has(light_index):
		return {"error": "Cam and directional light must not be inside the interactive target subtree."}
	if interactive_mesh_count == 0:
		return {"error": "The exported robot target has no mesh to tap."}
	var channels: Array = animations[0].get("channels", [])
	if channels.is_empty():
		return {"error": "Nod clip has no animation channels."}
	for channel: Dictionary in channels:
		var target: Dictionary = channel.get("target", {})
		if target.get("path") != "rotation" or not target_subtree.has(int(target.get("node", -1))):
			return {"error": "Nod must affect only rotation under the target subtree."}
	return {"scene": {
		"schemaVersion": 1,
		"runtimeVersion": "0.1.0",
		"entryScene": "robot",
		"models": [{"id": "robot", "file": MODEL_FILE, "targetNode": target_name}],
		"camera": {"model": "robot", "node": camera_name},
		"ambientLight": {"color": [1, 1, 1], "intensity": 0.7},
		"clips": [{"id": "nod", "model": "robot", "name": CLIP_NAME, "loop": "none"}],
		"interactions": [{"event": "tap", "target": "robot", "action": {"type": "playClip", "clip": "nod"}}],
	}}

func _name_count(nodes: Array, node_name: String) -> int:
	var count := 0
	for node: Dictionary in nodes:
		if node.get("name", "") == node_name:
			count += 1
	return count

func _fail(message: String, error: Error = FAILED) -> Error:
	add_message(EXPORT_MESSAGE_ERROR, "WeChat Lite", message)
	push_error("WeChat Lite M0: " + message)
	return error
