@tool
extends RefCounted
## The game code in res://game/: collects it for an export, and creates the first files.

const FOLDER := "game"
const SOURCE_DIR := "res://" + FOLDER
const PLACEHOLDER := FOLDER + "/main.js" # In the runtime template, for projects without game code.
const STARTER_DIR := "res://addons/wechat_lite/game_template/"
const TYPES_FILE := "types/lite.d.ts"
const EXTENSIONS := ["ts", "js"]
# Files that code may try to load, although the mini game cannot. Anything else in the folder is Godot's business.
const NOT_LOADABLE := ["json", "tsx", "jsx", "mts", "cts", "mjs", "cjs"]
const TOOL_FILES := ["tsconfig.json", "jsconfig.json", "package.json", "package-lock.json"]

var files: Dictionary = {} # Path in the exported project -> bytes. Empty if the project has no game code.
var uses_typescript := false
var issues := PackedStringArray()
var warnings := PackedStringArray()

func read() -> void:
	if not DirAccess.dir_exists_absolute(SOURCE_DIR):
		return
	_read_folder(FOLDER)
	if files.is_empty(): # Just a folder of the Godot project with this name.
		issues.clear()
		warnings.clear()
		return
	if not files.has(FOLDER + "/main.ts") and not files.has(FOLDER + "/main.js"):
		issues.append("game: there is code, but no main.ts or main.js to start it")
	for path: String in files:
		if path.get_extension() == "ts":
			uses_typescript = true
			if files.has(path.get_basename() + ".js"):
				issues.append("%s: there is also a %s.js; keep only one of them" % [path, path.get_file().get_basename()])

func _read_folder(folder: String) -> void:
	var dir := DirAccess.open("res://" + folder)
	if dir == null:
		issues.append("%s: the folder cannot be read" % folder)
		return
	for name in dir.get_files():
		var path := folder.path_join(name)
		if name.ends_with(".d.ts"): # Only for the code editor.
			continue
		if not name.get_extension() in EXTENSIONS:
			if name.get_extension().to_lower() in NOT_LOADABLE + EXTENSIONS and not name in TOOL_FILES:
				warnings.append("%s: not exported. Game code can only load .ts and .js files." % path)
			continue
		# Listed in any case, so that a problem with the only file does not look like a project without code.
		files[path] = FileAccess.get_file_as_bytes("res://" + path)
		if FileAccess.get_open_error() != OK:
			issues.append("%s: the file cannot be read" % path)
		elif dir.is_link("res://" + path):
			issues.append("%s: symbolic links are not supported" % path)
		elif not preload("res://addons/wechat_lite/package_writer.gd").is_safe_path(path):
			issues.append("%s: use only letters, digits, \"_\", \"-\" and \".\" in the names of code files and their folders" % path)
	for name in dir.get_directories():
		var path := folder.path_join(name)
		if name == "node_modules":
			warnings.append("%s: not exported. Game code cannot use npm packages." % path)
		elif dir.is_link("res://" + path):
			issues.append("%s: symbolic links are not supported" % path)
		else:
			_read_folder(path)

## Adds what is missing to start writing game code, and updates the generated types. Returns an error message.
static func create_missing() -> String:
	var code := new()
	code.read()
	var error := ""
	if code.files.is_empty():
		error = _copy_starter("main.ts")
	if error.is_empty() and not FileAccess.file_exists(SOURCE_DIR.path_join("tsconfig.json")):
		error = _copy_starter("tsconfig.json")
	var types := SOURCE_DIR.path_join(TYPES_FILE)
	if error.is_empty() and (not FileAccess.file_exists(types) or _is_generated(types)):
		error = _copy_starter(TYPES_FILE)
	return error

## The first line says so; without it, the file is the user's own.
static func _is_generated(path: String) -> bool:
	return FileAccess.get_file_as_string(path).get_slice("\n", 0).strip_edges() == FileAccess.get_file_as_string(STARTER_DIR + TYPES_FILE).get_slice("\n", 0)

static func _copy_starter(name: String) -> String:
	var target := SOURCE_DIR.path_join(name)
	var bytes := FileAccess.get_file_as_bytes(STARTER_DIR + name)
	if bytes.is_empty():
		return "The addon file %s is missing." % (STARTER_DIR + name)
	if FileAccess.file_exists(target) and FileAccess.get_file_as_bytes(target) == bytes:
		return ""
	DirAccess.make_dir_recursive_absolute(target.get_base_dir())
	var file := FileAccess.open(target, FileAccess.WRITE)
	if file == null or not file.store_buffer(bytes):
		return "Unable to write %s: %s" % [target, error_string(FileAccess.get_open_error())]
	return ""
