@tool
extends RefCounted
## Exports the prepared scene to one GLB, reads it back, and builds scene.json from what is really in it.

const SceneReader = preload("res://addons/wechat_lite/scene_reader.gd")
const MODEL_ID := "main"
const MODEL_FILE := "assets/main.glb"
## Keep in sync with runtime/src/contract.ts.
const MAX_FILE_BYTES := 8 * 1024 * 1024
const EXTENSIONS := ["GODOT_single_root", "KHR_lights_punctual", "KHR_materials_unlit", "KHR_materials_emissive_strength"]

var error := ""
var warnings := PackedStringArray()
var glb := PackedByteArray()
var scene: Dictionary = {}

func export_scene(reader: SceneReader) -> void:
	# Node metadata "extras" is written to the glTF node's extras.
	var document := GLTFDocument.new()
	var state := GLTFState.new()
	var err := document.append_from_scene(reader.root, state)
	if err == OK:
		glb = document.generate_buffer(state)
	if err != OK or glb.is_empty():
		error = "GLTFDocument could not export the scene: %s" % error_string(err)
		return
	if glb.size() >= 12 and glb.decode_u32(8) == glb.size() + 8:
		glb.encode_u32(8, glb.size()) # Without meshes and animations, Godot (4.9-dev) counts the header of a chunk that it does not write.
	if glb.size() > MAX_FILE_BYTES:
		error = "The model is %s; the limit is %s. Simplify the meshes." % [String.humanize_size(glb.size()), String.humanize_size(MAX_FILE_BYTES)]
		return
	var data := _parse(glb)
	if data.is_empty():
		error = "The exported GLB is invalid."
		return
	error = _verify(data, reader)
	if not error.is_empty():
		error = "The exported GLB does not match the scene: " + error
		return
	_report_duplicates(data)
	scene = {
		"schemaVersion": 4,
		"runtimeVersion": "0.4.0",
		"entryScene": MODEL_ID,
		"models": [{"id": MODEL_ID, "file": MODEL_FILE}],
		"nodes": reader.nodes,
		"camera": {"model": MODEL_ID, "node": reader.camera_id},
		"background": _linear(reader.background),
		# three.js divides ambient light by PI, Godot does not.
		"ambientLight": {"color": _linear(reader.ambient["color"]), "intensity": reader.ambient["energy"] * PI},
		"clips": reader.clips.map(func(c: Dictionary) -> Dictionary: return {
			"id": c["id"], "model": MODEL_ID, "name": c["id"], "player": c["player"], "loop": c["loop"], "autoplay": c["autoplay"],
			"source": c["source"], "playerPath": c["path"]}),
		"interactions": reader.interactions.map(func(i: Dictionary) -> Dictionary: return {
			"event": i["event"], "target": i["target"], "action": {"type": "playClip", "clip": i["clip"]}}),
		"ui": {"size": [reader.ui_size.x, reader.ui_size.y], "nodes": reader.ui_nodes},
	}

static func _linear(color: Color) -> Array:
	var c := color.srgb_to_linear().clamp()
	return [c.r, c.g, c.b]

static func _parse(bytes: PackedByteArray) -> Dictionary:
	if bytes.size() < 20 or bytes.decode_u32(0) != 0x46546c67 or bytes.decode_u32(4) != 2 or bytes.decode_u32(8) != bytes.size():
		return {}
	var size := bytes.decode_u32(12)
	if bytes.decode_u32(16) != 0x4e4f534a or size > bytes.size() - 20:
		return {}
	var parsed: Variant = JSON.parse_string(bytes.slice(20, 20 + size).get_string_from_utf8())
	return parsed if parsed is Dictionary else {}

## GLTFDocument returns OK even when it drops things, so compare the result with the scene.
static func _verify(data: Dictionary, reader: SceneReader) -> String:
	for key: String in ["extensionsUsed", "extensionsRequired"]:
		for extension: String in data.get(key, []):
			if extension not in EXTENSIONS:
				return "unexpected glTF extension %s." % extension
	if not data.get("images", []).is_empty() or not data.get("textures", []).is_empty():
		return "it contains textures."
	var nodes: Array = data.get("nodes", [])
	var found := {"meshes": 0, "skinned": 0, "cameras": 0, "lights": 0}
	var ids: Dictionary = {}
	for i in nodes.size():
		var node: Dictionary = nodes[i]
		found["meshes"] += int(node.has("mesh"))
		found["skinned"] += int(node.has("skin"))
		found["cameras"] += int(node.has("camera"))
		found["lights"] += int(node.get("extensions", {}).has("KHR_lights_punctual"))
		var id: Variant = node.get("extras", {}).get("lite_id")
		if id != null:
			if ids.has(id):
				return "lite_id \"%s\" appears twice." % id
			ids[id] = i
	for key: String in found:
		if found[key] != reader.expected[key]:
			return "%d %s expected, %d found." % [reader.expected[key], key, found[key]]
	for node in reader.nodes:
		if not ids.has(node["id"]):
			return "node \"%s\" is missing." % node["path"]
	if not ids.has(reader.camera_id) or not nodes[ids[reader.camera_id]].has("camera"):
		return "the camera is missing."
	for interaction in reader.interactions:
		if not ids.has(interaction["target"]) or not _has_mesh(nodes, ids[interaction["target"]]):
			return "tap target \"%s\" is missing or has no mesh." % interaction["target"]
	var animations: Dictionary = {}
	for animation: Dictionary in data.get("animations", []):
		animations[animation.get("name", "")] = animation.get("channels", []).size()
	if animations.size() != data.get("animations", []).size() or animations.size() != reader.clips.size():
		return "%d animations expected, %d found." % [reader.clips.size(), animations.size()]
	for clip in reader.clips:
		if animations.get(clip["id"], 0) != clip["channels"]:
			return "animation \"%s\" should have %d channels, but has %d." % [clip["source"], clip["channels"], animations.get(clip["id"], 0)]
	return ""

static func _has_mesh(nodes: Array, index: int) -> bool:
	return nodes[index].has("mesh") or nodes[index].get("children", []).any(func(child: float) -> bool: return _has_mesh(nodes, int(child)))

## GLTFDocument stores a mesh again for every instance that uses it.
func _report_duplicates(data: Dictionary) -> void:
	var binary := 28 + glb.decode_u32(12)
	var seen: Dictionary = {}
	var copies := 0
	var wasted := 0
	for mesh: Dictionary in data.get("meshes", []):
		var bytes := PackedByteArray()
		for primitive: Dictionary in mesh.get("primitives", []):
			for accessor: float in primitive.get("attributes", {}).values() + ([primitive["indices"]] if primitive.has("indices") else []):
				var view: Dictionary = data["bufferViews"][int(data["accessors"][int(accessor)].get("bufferView", 0))]
				var start := binary + int(view.get("byteOffset", 0))
				bytes.append_array(glb.slice(start, start + int(view["byteLength"])))
		if seen.has(bytes):
			copies += 1
			wasted += bytes.size()
		seen[bytes] = true
	if wasted >= 64 * 1024:
		warnings.append("%d repeated meshes are stored again for each instance, using %s." % [copies, String.humanize_size(wasted)])
