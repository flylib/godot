@tool
@icon("res://addons/wechat_lite/logo.svg")
class_name LiteSafeArea
extends Control
## Put controls below it to keep them clear of notches and the WeChat menu button.
## In the mini game it covers the free part of its parent. In Godot, which knows neither, it always covers all of it.

func _init() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
