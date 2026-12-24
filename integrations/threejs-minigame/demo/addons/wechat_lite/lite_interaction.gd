@icon("res://addons/wechat_lite/logo.svg")
class_name LiteInteraction
extends Node
## Add as a child of the Node3D to interact with. Read by the WeChat Lite exporter; does nothing in Godot.

enum LiteEvent { TAP }

@export var event := LiteEvent.TAP
## Animation to play, named as in the AnimationPlayer ("Nod", or "library/Nod").
@export var clip: StringName
## Only needed when more than one AnimationPlayer has this animation.
@export_node_path("AnimationPlayer") var player: NodePath
