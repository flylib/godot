extends SceneTree
## Does what the menu item "Open Game Code Folder" does, without opening the folder.

func _init() -> void:
	print("CREATED ", preload("res://addons/wechat_lite/game_code.gd").create_missing())
	quit()
