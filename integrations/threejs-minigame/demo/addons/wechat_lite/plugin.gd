@tool
extends EditorPlugin

const WeChatLitePlatform = preload("res://addons/wechat_lite/export_platform.gd")
const GameCode = preload("res://addons/wechat_lite/game_code.gd")
const OPEN_CODE_ITEM := "Open Game Code Folder"
var platform: EditorExportPlatformExtension

func _enter_tree() -> void:
	platform = WeChatLitePlatform.new()
	add_export_platform(platform)
	add_tool_menu_item(OPEN_CODE_ITEM, _open_game_code)

func _exit_tree() -> void:
	remove_tool_menu_item(OPEN_CODE_ITEM)
	if platform != null:
		remove_export_platform(platform)
		platform = null

## Godot does not show .ts files, so this opens them in the system's file manager. Adds the first files if needed.
func _open_game_code() -> void:
	var error := GameCode.create_missing()
	if error.is_empty():
		OS.shell_show_in_file_manager(ProjectSettings.globalize_path(GameCode.SOURCE_DIR), true)
	else:
		EditorInterface.get_editor_toaster().push_toast(error, EditorToaster.SEVERITY_ERROR)
