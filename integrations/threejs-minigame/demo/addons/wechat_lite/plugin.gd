@tool
extends EditorPlugin

const WeChatLitePlatform = preload("res://addons/wechat_lite/export_platform.gd")
var platform: EditorExportPlatformExtension

func _enter_tree() -> void:
	platform = WeChatLitePlatform.new()
	add_export_platform(platform)

func _exit_tree() -> void:
	if platform != null:
		remove_export_platform(platform)
		platform = null
