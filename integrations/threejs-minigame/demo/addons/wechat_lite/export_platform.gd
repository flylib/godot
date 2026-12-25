@tool
extends EditorExportPlatformExtension

const SCENE_OPTION := "scene/entry"
# Preset option names are stored in export_presets.cfg: do not rename them.
const NAME_OPTION := "project/name"
const APP_ID_OPTION := "project/app_id"
const ORIENTATION_OPTION := "project/orientation"
const MAX_SIZE_OPTION := "package/max_size_mib"
const ORIENTATIONS := ["portrait", "landscape"]
const SCENE_FILE := "scene.json"
const MAIN_PACKAGE_MIB := 4.0 # WeChat's limit for a game without subpackages.
const MAX_PACKAGE_MIB := 20.0

const SceneReader = preload("res://addons/wechat_lite/scene_reader.gd")
const GlbExporter = preload("res://addons/wechat_lite/glb_exporter.gd")
const PackageWriter = preload("res://addons/wechat_lite/package_writer.gd")
const GameCode = preload("res://addons/wechat_lite/game_code.gd")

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
	# "json" writes a DevTools project folder; the dialog only offers files, so its folder is used.
	return ["json", "zip"]

func _get_export_options() -> Array[Dictionary]:
	return [
		{"name": SCENE_OPTION, "type": TYPE_STRING, "hint": PROPERTY_HINT_FILE, "hint_string": "*.tscn", "default_value": ""},
		# Empty name and ID mean "keep what the exported project already has".
		{"name": NAME_OPTION, "type": TYPE_STRING, "hint": PROPERTY_HINT_PLACEHOLDER_TEXT, "hint_string": "Godot project name", "default_value": ""},
		{"name": APP_ID_OPTION, "type": TYPE_STRING, "hint": PROPERTY_HINT_PLACEHOLDER_TEXT, "hint_string": "DevTools guest ID", "default_value": ""},
		{"name": ORIENTATION_OPTION, "type": TYPE_INT, "hint": PROPERTY_HINT_ENUM, "hint_string": "Portrait,Landscape", "default_value": 0},
		{"name": MAX_SIZE_OPTION, "type": TYPE_FLOAT, "hint": PROPERTY_HINT_RANGE, "hint_string": "0.5,%s,0.1,suffix:MiB" % MAX_PACKAGE_MIB, "default_value": MAIN_PACKAGE_MIB},
	]

func _entry_path(preset: EditorExportPreset) -> String:
	var entry := _text_option(preset, SCENE_OPTION)
	if entry.is_empty():
		entry = str(ProjectSettings.get_setting("application/run/main_scene", ""))
	return ResourceUID.ensure_path(entry)

func _text_option(preset: EditorExportPreset, option: String) -> String:
	var value: Variant = preset.get(option)
	return "" if value == null else str(value).strip_edges()

## What is wrong with an option, or an empty string. Shown in the export dialog and checked before exporting.
func _get_export_option_warning(preset: EditorExportPreset, option: StringName) -> String:
	var value: Variant = preset.get(option)
	match String(option):
		SCENE_OPTION:
			var entry := _entry_path(preset)
			if not (entry.begins_with("res://") and entry.ends_with(".tscn") and FileAccess.file_exists(entry)):
				return "Choose a saved .tscn scene in Scene > Entry, or set the project's main scene."
		NAME_OPTION:
			var name := _text_option(preset, option)
			if name.length() > 64 or RegEx.create_from_string("[\\x00-\\x1f\\x7f]").search(name) != null:
				return "Project > Name must be a single line of at most 64 characters."
		APP_ID_OPTION:
			var id := _text_option(preset, option)
			if not id.is_empty() and RegEx.create_from_string("^wx[0-9a-f]{16}$").search(id) == null:
				return "Project > App ID must be \"wx\" followed by 16 lowercase hexadecimal digits. Leave it empty to use DevTools' guest ID."
		ORIENTATION_OPTION:
			if value != null and (not value is int or value < 0 or value >= ORIENTATIONS.size()):
				return "Project > Orientation must be Portrait or Landscape."
		MAX_SIZE_OPTION:
			# Written so that NaN fails too.
			if value != null and not ((value is float or value is int) and value > 0.0 and value <= MAX_PACKAGE_MIB):
				return "Package > Max Size must be more than 0 and at most %d MiB." % MAX_PACKAGE_MIB
	return ""

func _has_valid_export_configuration(_preset: EditorExportPreset, _debug: bool) -> bool:
	set_config_missing_templates(false)
	return true

func _has_valid_project_configuration(preset: EditorExportPreset) -> bool:
	var problems := PackedStringArray()
	for option in _get_export_options():
		var problem := _get_export_option_warning(preset, option["name"])
		if not problem.is_empty():
			problems.append(problem)
	if not problems.is_empty():
		set_config_error("\n".join(problems))
	return problems.is_empty()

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
	var as_zip := path.get_extension().to_lower() == "zip"
	if not as_zip and path.get_extension().to_lower() != "json":
		return _fail("Select a .json file name to export a project folder, or a .zip file.")
	var output := ProjectSettings.globalize_path(path)
	if output.is_relative_path(): # As stored in export_presets.cfg: relative to the project.
		output = ProjectSettings.globalize_path("res://").path_join(output)
	output = output.simplify_path()
	if not as_zip:
		output = output.get_base_dir()
	if not DirAccess.dir_exists_absolute(output.get_base_dir() if as_zip else output):
		return _fail("The output folder does not exist.")
	if PackageWriter.is_inside_project(output):
		return _fail("The output must be outside the Godot project, or the editor would import the exported files.")
	# The dialog and command line check this first, but other callers of export_project() may not.
	if not _has_valid_project_configuration(preset):
		return _fail(get_config_error())
	var reader := SceneReader.new()
	reader.read(_entry_path(preset))
	var code := GameCode.new()
	code.read()
	if not reader.issues.is_empty() or not code.issues.is_empty():
		reader.free_scene()
		return _fail_all(reader.issues + code.issues)
	var model := GlbExporter.new()
	model.export_scene(reader)
	reader.free_scene()
	if not model.error.is_empty():
		return _fail(model.error, ERR_INVALID_DATA)
	var files: Dictionary = {
		SCENE_FILE: JSON.stringify(model.scene, "\t").to_utf8_buffer(),
		GlbExporter.MODEL_FILE: model.glb,
	}
	var manifest_items: Array[Dictionary] = []
	for filename: String in files:
		var bytes: PackedByteArray = files[filename]
		manifest_items.append({"path": filename, "bytes": bytes.size(), "sha256": PackageWriter.sha256(bytes)})
	var manifest := JSON.stringify({"schemaVersion": 1, "files": manifest_items}, "\t").to_utf8_buffer()
	files["manifest.json"] = manifest

	var package: Dictionary = PackageWriter.add_template(files)
	if package.has("error"):
		return _fail(package["error"])
	files = package["files"]
	if not code.files.is_empty():
		files.erase(GameCode.PLACEHOLDER)
		files.merge(code.files)
	var orientation: Variant = preset.get(ORIENTATION_OPTION)
	var settings: Dictionary = {} # Only what is filled in: these replace values in an existing project.
	if not _text_option(preset, NAME_OPTION).is_empty():
		settings["projectname"] = _text_option(preset, NAME_OPTION)
	if not _text_option(preset, APP_ID_OPTION).is_empty():
		settings["appid"] = _text_option(preset, APP_ID_OPTION)
	var defaults := settings.duplicate()
	var project_name := str(ProjectSettings.get_setting("application/config/name", "")).strip_edges().left(64)
	if not settings.has("projectname") and not project_name.is_empty():
		defaults["projectname"] = project_name
	files[PackageWriter.GAME_CONFIG] = PackageWriter.edit_json(files[PackageWriter.GAME_CONFIG], {"deviceOrientation": ORIENTATIONS[0 if orientation == null else orientation]})
	files[PackageWriter.PROJECT_CONFIG] = PackageWriter.edit_project_config(files[PackageWriter.PROJECT_CONFIG], defaults)
	if code.uses_typescript:
		files[PackageWriter.PROJECT_CONFIG] = PackageWriter.enable_typescript(files[PackageWriter.PROJECT_CONFIG])
	if files[PackageWriter.GAME_CONFIG].is_empty() or files[PackageWriter.PROJECT_CONFIG].is_empty():
		return _fail("The addon runtime template has an invalid configuration file.")
	var total_bytes := 0
	for bytes: PackedByteArray in files.values():
		total_bytes += bytes.size()
	var warnings := reader.warnings + model.warnings + code.warnings
	if not reader.ui_nodes.is_empty() and reader.ui_size.x != reader.ui_size.y and (reader.ui_size.x > reader.ui_size.y) != (orientation == 1):
		warnings.append("The UI is made for a %s window of %d x %d, but Project > Orientation is %s." % [ORIENTATIONS[int(reader.ui_size.x > reader.ui_size.y)], reader.ui_size.x, reader.ui_size.y, ORIENTATIONS[int(orientation == 1)]])
	if code.files.is_empty():
		warnings.append_array(reader.hidden_warnings)
	var max_size: Variant = preset.get(MAX_SIZE_OPTION)
	var max_mib: float = MAIN_PACKAGE_MIB if max_size == null else max_size
	var size_mib := total_bytes / 1048576.0
	if size_mib > max_mib:
		return _fail("The project is %.2f MiB; Package > Max Size allows %.2f MiB. The model takes %.2f MiB." % [size_mib, max_mib, model.glb.size() / 1048576.0])
	if size_mib > MAIN_PACKAGE_MIB:
		warnings.append("The project is %.2f MiB. WeChat allows 4 MiB without subpackages, so it cannot be uploaded yet." % size_mib)
	var write_error: String = PackageWriter.write_zip(output, files) if as_zip else PackageWriter.write_directory(output, files, settings, code.uses_typescript)
	if not write_error.is_empty():
		return _fail(write_error)
	if not as_zip:
		warnings.append_array(PackageWriter.overridden_settings(output, settings, code.uses_typescript))
	for warning in warnings:
		add_message(EXPORT_MESSAGE_WARNING, "WeChat Lite", warning)
		print("WeChat Lite warning: " + warning)
	add_message(EXPORT_MESSAGE_INFO, "WeChat Lite", "Exported WeChat mini game %s: %s" % ["ZIP" if as_zip else "project folder", output])
	print("WeChat Lite exported: %s" % output)
	return OK

func _fail_all(issues: PackedStringArray) -> Error:
	for issue in issues:
		add_message(EXPORT_MESSAGE_ERROR, "WeChat Lite", issue)
	push_error("WeChat Lite: %d problem(s):\n- %s" % [issues.size(), "\n- ".join(issues)])
	return ERR_INVALID_DATA

func _fail(message: String, error: Error = FAILED) -> Error:
	add_message(EXPORT_MESSAGE_ERROR, "WeChat Lite", message)
	push_error("WeChat Lite: " + message)
	return error
