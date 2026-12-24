@tool
extends RefCounted
## Turns exported content plus the prebuilt runtime into a WeChat DevTools project (folder or ZIP).
## Methods return an error message; an empty string means success.

const TEMPLATE_DIR := "res://addons/wechat_lite/template/"
const TEMPLATE_INDEX := "template.json"
const GAME_CONFIG := "game.json"
const PROJECT_CONFIG := "project.config.json"
const PRIVATE_CONFIG := "project.private.config.json"
const TOURIST_APP_ID := "wx6ac3f5090a6b99c5" # DevTools' built-in guest ID for mini games.
const MARKER := ".wechat-lite.json"
const MARKER_TOOL := "godot-wechat-lite"

## Adds the runtime files to `content` (path -> bytes). Result: {files} or {error}.
static func add_template(content: Dictionary) -> Dictionary:
	var index: Variant = JSON.parse_string(FileAccess.get_file_as_string(TEMPLATE_DIR + TEMPLATE_INDEX))
	if not index is Dictionary or not index.get("files") is Array:
		return {"error": "The addon runtime template is missing or invalid. Run `npm run pack-template` in runtime/."}
	var files: Dictionary = content.duplicate()
	for item: Dictionary in index["files"]:
		var bytes := FileAccess.get_file_as_bytes(TEMPLATE_DIR + str(item["path"]))
		if sha256(bytes) != item["sha256"]:
			return {"error": "Addon runtime template file is missing or damaged: %s" % item["path"]}
		if files.has(item["path"]):
			return {"error": "Exported content collides with a runtime file: %s" % item["path"]}
		files[item["path"]] = bytes
	return {"files": files}

## Sets top-level values in a JSON object without reformatting anything else: Godot's JSON would turn 2 into 2.0.
## Returns empty bytes if that is not possible.
static func edit_json(bytes: PackedByteArray, values: Dictionary) -> PackedByteArray:
	var text := bytes.get_string_from_utf8()
	var expected: Variant = JSON.parse_string(text)
	if not expected is Dictionary:
		return PackedByteArray()
	var changed := false
	for key: String in values:
		if expected.has(key) and _is_same(expected[key], values[key]):
			continue
		changed = true
		var value := JSON.stringify(values[key])
		var span := _find_json_value(text, key)
		if span.y > 0:
			text = text.left(span.x) + value + text.substr(span.y)
		else:
			text = text.insert(text.find("{") + 1, "\n  %s: %s%s" % [JSON.stringify(key), value, "\n" if expected.is_empty() else ","])
		expected[key] = values[key]
	if not changed:
		return bytes
	if JSON.parse_string(text) != expected:
		return PackedByteArray()
	return text.to_utf8_buffer()

## GDScript cannot compare values of different types, such as false and an array.
static func _is_same(a: Variant, b: Variant) -> bool:
	return typeof(a) == typeof(b) and a == b

## Start and end of the value of a top-level key in valid JSON; (0, 0) if absent.
static func _find_json_value(text: String, key: String) -> Vector2i:
	var found := Vector2i.ZERO
	var depth := 0
	var name := ""
	var start := -1
	var i := 0
	while i < text.length():
		var c := text[i]
		if c == "\"":
			var end := i + 1
			while text[end] != "\"":
				end += 2 if text[end] == "\\" else 1
			if depth == 1 and start == -1:
				name = JSON.parse_string(text.substr(i, end + 1 - i))
			i = end + 1
			continue
		if c in ["{", "["]:
			depth += 1
		elif c in ["}", "]"]:
			depth -= 1
		if depth == 1 and c == ":" and start == -1:
			start = i + 1
		elif start != -1 and (depth == 0 or depth == 1 and c == ","):
			if name == key: # Parsers use the last one if a key is repeated.
				var raw := text.substr(start, i - start)
				found = Vector2i(start + raw.length() - raw.strip_edges(true, false).length(), start + raw.strip_edges(false, true).length())
			start = -1
		i += 1
	return found

static func edit_project_config(bytes: PackedByteArray, settings: Dictionary) -> PackedByteArray:
	settings = settings.duplicate()
	if settings.has("appid"):
		settings["isGameTourist"] = settings["appid"] == TOURIST_APP_ID
	return edit_json(bytes, settings)

## DevTools only compiles .ts files if the project asks for it. Keeps other compiler plugins, such as "sass".
static func enable_typescript(bytes: PackedByteArray) -> PackedByteArray:
	var text := bytes.get_string_from_utf8()
	var config: Variant = JSON.parse_string(text)
	if not config is Dictionary or not config.get("setting", {}) is Dictionary:
		return PackedByteArray()
	var plugins: Variant = config.get("setting", {}).get("useCompilerPlugins")
	if plugins is Array and "typescript" in plugins:
		return bytes
	var setting := {"useCompilerPlugins": (plugins if plugins is Array else []) + ["typescript"]}
	if not config.has("setting"):
		return edit_json(bytes, {"setting": setting})
	var span := _find_json_value(text, "setting")
	var edited := edit_json(text.substr(span.x, span.y - span.x).to_utf8_buffer(), setting)
	if edited.is_empty():
		return edited
	return (text.left(span.x) + edited.get_string_from_utf8() + text.substr(span.y)).to_utf8_buffer()

## DevTools lets project.private.config.json win over project.config.json, and that file belongs to the user.
static func overridden_settings(root: String, settings: Dictionary, typescript: bool) -> PackedStringArray:
	var result := PackedStringArray()
	var path := root.path_join(PRIVATE_CONFIG)
	var private: Variant = JSON.parse_string(FileAccess.get_file_as_string(path)) if FileAccess.file_exists(path) else null
	if private is Dictionary:
		for key: String in settings:
			if private.has(key) and not _is_same(private[key], settings[key]):
				result.append("%s sets %s to \"%s\", which overrides \"%s\" from the preset. Change it in DevTools or in that file." % [PRIVATE_CONFIG, key, private[key], settings[key]])
		var setting: Variant = private.get("setting")
		if typescript and setting is Dictionary and setting.has("useCompilerPlugins"):
			var plugins: Variant = setting["useCompilerPlugins"]
			if not plugins is Array or not "typescript" in plugins:
				result.append("%s turns off TypeScript, so the game code will not run. Add \"typescript\" to setting.useCompilerPlugins in that file." % PRIVATE_CONFIG)
	return result

static func sha256(bytes: PackedByteArray) -> String:
	var context := HashingContext.new()
	context.start(HashingContext.HASH_SHA256)
	if not bytes.is_empty():
		context.update(bytes)
	return context.finish().hex_encode()

## Lists the files owned by the exporter. DevTools rewrites project.config.json, so it is not owned.
static func _marker(files: Dictionary) -> PackedByteArray:
	var items: Array[Dictionary] = []
	for path: String in files:
		if path != PROJECT_CONFIG:
			items.append({"path": path, "sha256": sha256(files[path])})
	return JSON.stringify({"tool": MARKER_TOOL, "schemaVersion": 1, "files": items}, "\t").to_utf8_buffer()

## Resolves symlinks so that a link cannot hide an output located inside the project.
static func real_path(path: String) -> String:
	path = path.simplify_path()
	var dir := DirAccess.open(path.get_base_dir())
	if dir == null:
		return path
	for _attempt in 40:
		var parts := path.split("/")
		var current := parts[0]
		var resolved := false
		for i in range(1, parts.size()):
			var parent := current
			current += "/" + parts[i]
			if dir.is_link(current):
				var target := dir.read_link(current)
				if target.is_relative_path():
					target = parent + "/" + target
				path = "/".join(PackedStringArray([target]) + parts.slice(i + 1)).simplify_path()
				resolved = true
				break
		if not resolved:
			break
	return path

static func is_inside_project(path: String) -> bool:
	var project := real_path(ProjectSettings.globalize_path("res://").trim_suffix("/")) + "/"
	var output := real_path(path) + "/"
	if OS.get_name() in ["macOS", "Windows"]: # Case-insensitive by default.
		return output.to_lower().begins_with(project.to_lower())
	return output.begins_with(project)

static func write_zip(path: String, files: Dictionary) -> String:
	if FileAccess.file_exists(path):
		return "Output ZIP already exists. Choose a fresh output file."
	files = files.duplicate()
	files[MARKER] = _marker(files)
	# Stage only this ZIP, verify the exact files by reading them back, then rename.
	var staged := "%s.tmp-%d-%d" % [path, OS.get_process_id(), Time.get_ticks_usec()]
	var packer := ZIPPacker.new()
	var err := packer.open(staged)
	if err == OK:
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
		err = ERR_ALREADY_EXISTS if FileAccess.file_exists(path) else DirAccess.rename_absolute(staged, path)
	if err != OK:
		if FileAccess.file_exists(staged):
			DirAccess.remove_absolute(staged)
		return "The ZIP was not completed: %s" % error_string(err)
	return ""

static func _verify_zip(path: String, expected: Dictionary) -> Error:
	var reader := ZIPReader.new()
	var err := reader.open(path)
	if err != OK:
		return err
	var seen: Dictionary = {}
	for filename: String in reader.get_files():
		# ZIPPacker adds an entry for every folder.
		if filename.ends_with("/") and expected.keys().any(func(p: String) -> bool: return p.begins_with(filename)):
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

## Creates the project in an empty folder, or updates one written by an earlier export.
## Files that the exporter does not own are never touched, except for `settings` and TypeScript in an existing project.config.json.
static func write_directory(root: String, files: Dictionary, settings: Dictionary, typescript: bool) -> String:
	files = files.duplicate()
	var plan := _plan_update(root, files)
	if not plan["error"].is_empty():
		return plan["error"]
	if plan["keep_config"]:
		# DevTools keeps the user's own settings here, so change only what the preset fills in.
		files[PROJECT_CONFIG] = edit_project_config(FileAccess.get_file_as_bytes(root.path_join(PROJECT_CONFIG)), settings)
		if typescript and not files[PROJECT_CONFIG].is_empty():
			files[PROJECT_CONFIG] = enable_typescript(files[PROJECT_CONFIG])
		if files[PROJECT_CONFIG].is_empty():
			return "Unable to update %s. Delete it, then export again to recreate it." % PROJECT_CONFIG
	files[MARKER] = _marker(files) # Written last.

	# DevTools recompiles on every write, so only replace files whose bytes changed.
	var changed: Array[String] = []
	var removed: Array[String] = plan["removed"]
	for path: String in files:
		var target := root.path_join(path)
		if _find_other_case(removed, path) != "" or not FileAccess.file_exists(target) or FileAccess.get_file_as_bytes(target) != files[path]:
			changed.append(path)
	if changed.is_empty() and removed.is_empty():
		return ""

	# Staged next to the output: same volume, and outside the folder that DevTools watches.
	var staging := "%s/.%s.wechat-lite-tmp-%d-%d" % [root.get_base_dir(), root.get_file(), OS.get_process_id(), Time.get_ticks_usec()]
	var error := ""
	for path in changed:
		error = _write_file(staging.path_join("new").path_join(path), files[path])
		if not error.is_empty():
			break
	if error.is_empty():
		error = _commit(root, staging, changed, removed)
	if error.begins_with("!"):
		return error.substr(1) # Rollback failed: the staging folder holds the only copy of some files.
	_remove_tree(staging)
	return error

static func _plan_update(root: String, files: Dictionary) -> Dictionary:
	var removed: Array[String] = []
	var plan := {"error": "", "keep_config": false, "removed": removed}
	var dir := DirAccess.open(root)
	if dir == null:
		plan["error"] = "Unable to read the output folder."
		return plan
	var marker_path := root.path_join(MARKER)
	var owned: Dictionary = {}
	if FileAccess.file_exists(marker_path):
		var marker: Variant = JSON.parse_string(FileAccess.get_file_as_string(marker_path))
		if not marker is Dictionary or marker.get("tool") != MARKER_TOOL or marker.get("schemaVersion") != 1 or not marker.get("files") is Array:
			plan["error"] = "%s is invalid or from another version. Export to an empty folder." % MARKER
			return plan
		for item: Variant in marker["files"]:
			if not item is Dictionary or not item.get("sha256") is String or not is_safe_path(item.get("path")):
				plan["error"] = "%s has an invalid entry. Export to an empty folder." % MARKER
				return plan
			owned[item["path"]] = item["sha256"]
	else:
		dir.include_hidden = true
		var others: Array = Array(dir.get_files()) + Array(dir.get_directories())
		others.erase(".DS_Store")
		if not others.is_empty():
			others.sort()
			plan["error"] = "The output folder is not empty and was not created by this exporter (found %s). Choose an empty folder." % ", ".join(PackedStringArray(others.slice(0, 5)))
			return plan

	var modified: Array[String] = []
	var foreign: Array[String] = []
	for path: String in owned.keys() + files.keys():
		var target := root.path_join(path)
		var parent := path
		while not parent.is_empty(): # The file and every folder above it, up to the output folder.
			if dir.is_link(root.path_join(parent)):
				plan["error"] = "The output contains a symbolic link: %s. Export to an empty folder." % parent
				return plan
			parent = parent.get_base_dir()
		if dir.dir_exists(target):
			plan["error"] = "A folder is in the way of an exported file: %s" % path
			return plan
		if path == PROJECT_CONFIG or not FileAccess.file_exists(target) or path in modified:
			continue
		if not owned.has(path):
			# After renaming Score.ts to score.ts, a case-insensitive disk finds the old file, which is then in `removed`.
			var renamed := _find_other_case(owned.keys(), path)
			if renamed.is_empty() or files.has(renamed) or path.get_file() in DirAccess.get_files_at(target.get_base_dir()):
				foreign.append(path)
		elif FileAccess.get_sha256(target) != owned[path]:
			modified.append(path)
		elif not files.has(path):
			removed.append(path)
	if not modified.is_empty():
		plan["error"] = "These exported files were edited, or a previous export was interrupted: %s. Move your edits elsewhere and delete these files, then export again." % ", ".join(PackedStringArray(modified))
		if modified.any(func(path: String) -> bool: return path.begins_with("game/")):
			plan["error"] += " Edit game code in the game folder of the Godot project."
		return plan
	if not foreign.is_empty():
		plan["error"] = "These files are not from this exporter and would be overwritten: %s" % ", ".join(PackedStringArray(foreign))
		return plan

	var config_path := root.path_join(PROJECT_CONFIG)
	if FileAccess.file_exists(config_path):
		var config: Variant = JSON.parse_string(FileAccess.get_file_as_string(config_path))
		if not config is Dictionary or config.get("compileType") != "game":
			plan["error"] = "%s is not a mini game project file. Delete it, then export again to recreate it." % PROJECT_CONFIG
			return plan
		plan["keep_config"] = true
	return plan

## The path in `paths` that differs from `path` only in upper and lower case, or an empty string.
static func _find_other_case(paths: Array, path: String) -> String:
	for other: String in paths:
		if other != path and other.to_lower() == path.to_lower():
			return other
	return ""

static func is_safe_path(path: Variant) -> bool:
	var pattern := RegEx.create_from_string("^[A-Za-z0-9_-][A-Za-z0-9_.-]*(/[A-Za-z0-9_-][A-Za-z0-9_.-]*)*$")
	return path is String and pattern.search(path) != null

static func _write_file(path: String, bytes: PackedByteArray) -> String:
	DirAccess.make_dir_recursive_absolute(path.get_base_dir())
	var file := FileAccess.open(path, FileAccess.WRITE)
	if file == null:
		return "Unable to write beside the output folder: %s" % error_string(FileAccess.get_open_error())
	file.store_buffer(bytes)
	file.close()
	if FileAccess.get_file_as_bytes(path) != bytes:
		return "Staged file does not match what was written: %s" % path.get_file()
	return ""

## Swaps files in one by one; any failure moves everything back.
static func _commit(root: String, staging: String, changed: Array[String], removed: Array[String]) -> String:
	var done: Array[PackedStringArray] = [] # Completed moves, as [from, to].
	var failed := ""
	for path in removed + changed:
		var target := root.path_join(path)
		var moves: Array[PackedStringArray] = []
		if FileAccess.file_exists(target):
			moves.append(PackedStringArray([target, staging.path_join("old").path_join(path)]))
		if path in changed:
			moves.append(PackedStringArray([staging.path_join("new").path_join(path), target]))
		for move in moves:
			DirAccess.make_dir_recursive_absolute(move[1].get_base_dir())
			var err := DirAccess.rename_absolute(move[0], move[1])
			if err != OK:
				failed = "Unable to replace %s: %s." % [path, error_string(err)]
				break
			done.append(move)
		if not failed.is_empty():
			break
	if failed.is_empty():
		return ""
	done.reverse()
	for move in done:
		if DirAccess.rename_absolute(move[1], move[0]) != OK:
			return "!%s Rollback also failed; the previous files are in %s" % [failed, staging]
	return failed + " The previous export was restored."

static func _remove_tree(path: String) -> void:
	var dir := DirAccess.open(path)
	if dir == null:
		return
	dir.include_hidden = true
	for file in dir.get_files():
		dir.remove(file)
	for child in dir.get_directories():
		_remove_tree(path.path_join(child))
	DirAccess.remove_absolute(path)
