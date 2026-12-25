@tool
extends RefCounted
## Reads the controls of a scene, which the runtime draws itself over the 3D picture.
## Sizes and theme styles are what Godot makes of them: the controls are laid out once in a viewport as large as the project's window.

const SAFE_AREA_SCRIPT := "res://addons/wechat_lite/lite_safe_area.gd"
const NODE_TYPES := ["CanvasLayer", "Control", "Label", "Button", "Panel", "ColorRect"]
## Keep in sync with runtime/src/contract.ts.
const MAX_NODES := 512
const MAX_TEXT := 4096
const MAX_FONT_SIZE := 1000
const MAX_DISTANCE := 100000.0
## Read below, or part of the size and position that Godot works out.
const USED := ["layer", "visible", "custom_minimum_size", "custom_maximum_size", "propagate_maximum_size", "layout_mode", "anchors_preset", "anchor_", "offset_left", "offset_top", "offset_right", "offset_bottom", "grow_",
	"mouse_filter", "theme", "theme_type_variation", "text", "label_settings", "horizontal_alignment", "vertical_alignment", "alignment", "disabled", "flat", "color"]
## Without effect in the mini game, or only together with settings that are refused.
const IGNORED := ["light_mask", "texture_filter", "texture_repeat", "oversampling_with_scale", "z_as_relative", "use_parent_material", "pivot_offset", "pivot_offset_ratio", "size_flags_", "offset_transform_position", "offset_transform_position_ratio",
	"offset_transform_scale", "offset_transform_rotation", "offset_transform_pivot", "offset_transform_pivot_ratio", "offset_transform_visual_only", "localize_numeral_system", "translation_context", "tooltip_", "focus_", "mouse_force_pass_scroll_events", "mouse_default_cursor_shape", "shortcut", "shortcut_", "accessibility_",
	"follow_viewport_scale", "transform", "autowrap_trim_flags", "justification_flags", "ellipsis_char", "tab_stops", "minimum_font_size", "maximum_font_size", "visible_characters_behavior", "language",
	"button_mask", "button_group", "button_pressed", "icon_alignment", "vertical_icon_alignment", "expand_icon"]
const STYLE_USED := ["resource_", "content_margin_", "bg_color", "draw_center", "border_width_", "border_color", "corner_", "anti_aliasing", "shadow_color", "shadow_offset"]
const LABEL_SETTINGS_USED := ["resource_", "line_spacing", "paragraph_spacing", "font", "font_", "outline_", "shadow_"] # Fonts and shadows are checked by _read_text().
const SIDES := [SIDE_LEFT, SIDE_TOP, SIDE_RIGHT, SIDE_BOTTOM]
const CORNERS := [CORNER_TOP_LEFT, CORNER_TOP_RIGHT, CORNER_BOTTOM_RIGHT, CORNER_BOTTOM_LEFT]

var issues := PackedStringArray()
var warnings := PackedStringArray()
var hidden_warnings := PackedStringArray()
var size := Vector2(ProjectSettings.get_setting("display/window/size/viewport_width"), ProjectSettings.get_setting("display/window/size/viewport_height"))
var nodes: Array[Dictionary] = [] ## As in scene.json.

var _entries: Array[Dictionary] = []
var _root: Node

## `tops` are the canvas layers and controls whose parents are 3D nodes. Takes their controls out of the scene and frees them.
func read(root: Node, tops: Array[Node]) -> void:
	_root = root
	for node in tops:
		_collect(node, {}, [0, 0])
	if _entries.is_empty():
		return
	_entries.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return a["order"] < b["order"])
	if _entries.size() > MAX_NODES:
		issues.append("The scene has %d UI nodes; the limit is %d." % [_entries.size(), MAX_NODES])
	for i in _entries.size():
		_entries[i]["index"] = i
		_check_settings(_entries[i])
	_check_project()

	# Inside the editor, controls get the editor's theme. These two give them the same as in a running game: the project's theme, then the default one.
	var viewport := SubViewport.new()
	viewport.size = size
	viewport.render_target_update_mode = SubViewport.UPDATE_DISABLED
	var screen: Node = viewport
	var path := str(ProjectSettings.get_setting("gui/theme/custom", ""))
	for theme: Theme in [ThemeDB.get_default_theme(), null if path.is_empty() else ResourceLoader.load(path, "Theme", ResourceLoader.CACHE_MODE_IGNORE)]:
		var parent := screen
		screen = Control.new()
		screen.theme = theme
		screen.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		parent.add_child(screen)
	(Engine.get_main_loop() as SceneTree).root.add_child(viewport)
	for entry in _entries:
		var node: Node = entry["node"]
		node.owner = null
		if node is Control and not node.get_parent() is Control:
			node.get_parent().remove_child(node)
			screen.add_child(node)
	for entry in _entries:
		nodes.append(_read_node(entry))
	viewport.free()

static func _is_safe_area(node: Node) -> bool:
	var script: Script = node.get_script()
	return script != null and script.resource_path == SAFE_AREA_SCRIPT

func _issue(entry: Dictionary, message: String) -> void:
	issues.append("%s: %s" % [entry["path"], message])

## Finds what is drawn after what: by canvas layer, then in tree order. Parents still come before their children.
func _collect(node: Node, parent: Dictionary, layer: Array) -> void:
	if node is CanvasLayer:
		parent = {} # It fills the screen and shows even if a control above it is hidden.
		layer = [node.layer, node.get_index()]
	var entry := {"node": node, "path": String(_root.get_path_to(node)), "parent": parent, "order": layer + [_entries.size()], "type": node.get_class()}
	_entries.append(entry)
	var type: String = entry["type"]
	if type not in NODE_TYPES:
		var hint := ""
		if node is Container:
			hint = " Containers cannot arrange their children yet; use a Control or Panel and place the children in it."
		elif node is TextureRect or node is TextureButton or node is NinePatchRect or node is TextureProgressBar:
			hint = " Images are not supported yet."
		_issue(entry, "node type %s is not supported.%s" % [type, hint])
	elif _is_safe_area(node) and type != "Control":
		_issue(entry, "LiteSafeArea only works on a plain Control, not on a %s." % type)
	if not node.visible:
		hidden_warnings.append("%s: hidden. It is exported, but stays hidden until game code shows it." % entry["path"])
	for child in node.get_children():
		if child is Control or child is CanvasLayer:
			_collect(child, entry, layer)
		elif child.get_script() != null:
			issues.append("%s: LiteInteraction does not work in the UI. Use game.ui(\"%s\").onTap() in the game code." % [_root.get_path_to(child), entry["path"]])
		else:
			issues.append("%s: a %s cannot be inside the UI; only %s can." % [_root.get_path_to(child), child.get_class(), ", ".join(NODE_TYPES)])

## Everything that is set and would look or work differently is refused, also settings that later versions of Godot may add.
static func _changed(object: Object, known: Array) -> PackedStringArray:
	var changed := PackedStringArray()
	var basic := ClassDB.class_get_property_list("Node").map(func(p: Dictionary) -> String: return p["name"]) if object is Node else []
	for property in object.get_property_list():
		var name: String = property["name"]
		if not property["usage"] & PROPERTY_USAGE_STORAGE or name == "script" or name in basic or name.begins_with("metadata/") or name.begins_with("theme_override_"):
			continue
		if known.any(func(k: String) -> bool: return name == k or (k.ends_with("_") and name.begins_with(k))):
			continue
		if object.get(name) != ClassDB.class_get_property_default_value(object.get_class(), name):
			changed.append(name)
	return changed

func _check_settings(entry: Dictionary) -> void:
	if entry["type"] not in NODE_TYPES:
		return
	var changed := _changed(entry["node"], USED + IGNORED)
	if "autowrap_mode" in changed:
		changed.remove_at(changed.find("autowrap_mode"))
		_issue(entry, "automatic line wrapping is not supported yet. Turn off Autowrap Mode and start new lines in the text with Enter.")
	if not changed.is_empty():
		_issue(entry, "unsupported settings: %s." % ", ".join(changed))

func _check_project() -> void:
	var stretch := "display/window/stretch/"
	if ProjectSettings.get_setting(stretch + "mode") != "canvas_items" or ProjectSettings.get_setting(stretch + "aspect") != "expand" or not is_equal_approx(ProjectSettings.get_setting(stretch + "scale"), 1.0):
		warnings.append("The UI is placed differently in Godot than in the mini game. In the project settings, set Display > Window > Stretch to Mode canvas_items, Aspect expand and Scale 1.")
	if not str(ProjectSettings.get_setting("gui/theme/custom_font", "")).is_empty():
		issues.append("The project setting GUI > Theme > Custom Font is not supported; the mini game uses the phone's own font.")
	if not ProjectSettings.get_setting("internationalization/locale/translations", PackedStringArray()).is_empty():
		warnings.append("Translations are not supported: texts of the UI are exported as they are in the scene.")

func _read_node(entry: Dictionary) -> Dictionary:
	var node: Node = entry["node"]
	var type: String = entry["type"]
	var parent: Dictionary = entry["parent"]
	var result := {
		"path": entry["path"], "type": {"Label": "label", "Button": "button"}.get(type, "box"), "parent": -1 if parent.is_empty() else parent["index"],
		"visible": node.visible, "disabled": type == "Button" and node.disabled,
		"anchors": [0.0, 0.0, 1.0, 1.0], "offsets": [0.0, 0.0, 0.0, 0.0], "safeArea": false, "blocksTouch": false, "text": null,
		"looks": {"normal": {"box": null, "textColor": _rgba(Color.WHITE)}, "pressed": null, "disabled": null},
	}
	if node is CanvasLayer:
		return result
	var control: Control = node
	var area: Vector2 = control.get_parent_area_size()
	if _is_safe_area(control):
		result["safeArea"] = true
		if not control.position.is_zero_approx() or not control.size.is_equal_approx(area):
			_issue(entry, "a LiteSafeArea must fill its parent; set its layout to Full Rect.")
		return result
	# The real rectangle, which is larger than the offsets say if the content needs it.
	var start := control.position
	var end := start + control.size
	result["anchors"] = SIDES.map(func(side: Side) -> float: return control.get_anchor(side))
	result["offsets"] = [start.x - control.anchor_left * area.x, start.y - control.anchor_top * area.y, end.x - control.anchor_right * area.x, end.y - control.anchor_bottom * area.y].map(
		func(v: float) -> float: return snappedf(v, 0.001))
	if result["offsets"].any(func(v: float) -> bool: return absf(v) > MAX_DISTANCE) or result["anchors"].any(func(v: float) -> bool: return absf(v) > 100.0):
		_issue(entry, "it is too large or too far away.")
	# A plain Control is often just a full screen parent. It would keep all touches from the 3D scene, which nobody expects.
	result["blocksTouch"] = control.mouse_filter != Control.MOUSE_FILTER_IGNORE if type == "Button" else type != "Control" and control.mouse_filter == Control.MOUSE_FILTER_STOP
	match type:
		"ColorRect":
			result["looks"]["normal"]["box"] = {"color": _rgba(control.color), "radius": 0, "border": 0, "borderColor": _rgba(Color.TRANSPARENT)}
		"Panel":
			result["looks"]["normal"]["box"] = _read_box(entry, "panel")
		"Label":
			_read_label(entry, result)
		"Button":
			_read_button(entry, result)
	return result

func _read_label(entry: Dictionary, result: Dictionary) -> void:
	var label: Label = entry["node"]
	var settings := label.label_settings
	var color := label.get_theme_color("font_color")
	if settings == null:
		result["text"] = _read_text(entry, label.text, label.get_theme_font("font"), label.get_theme_font_size("font_size"), label.get_theme_constant("line_spacing") + label.get_theme_constant("paragraph_spacing"),
			label.get_theme_constant("outline_size"), label.get_theme_color("font_outline_color"), label.get_theme_color("font_shadow_color"))
	else:
		color = settings.font_color
		var changed := _changed(settings, LABEL_SETTINGS_USED)
		if not changed.is_empty():
			_issue(entry, "its Label Settings use unsupported settings: %s." % ", ".join(changed))
		# Every line that game code can start is a paragraph.
		result["text"] = _read_text(entry, label.text, settings.font if settings.font != null else label.get_theme_font("font"), settings.font_size, settings.line_spacing + settings.paragraph_spacing,
			settings.outline_size, settings.outline_color, settings.shadow_color)
	if label.horizontal_alignment == HORIZONTAL_ALIGNMENT_FILL or label.vertical_alignment == VERTICAL_ALIGNMENT_FILL:
		_issue(entry, "the alignment Fill is not supported.")
	else:
		result["text"]["align"] = ["left", "center", "right"][label.horizontal_alignment]
		result["text"]["valign"] = ["top", "center", "bottom"][label.vertical_alignment]
	result["text"]["padding"] = SIDES.map(func(side: Side) -> float: return label.get_theme_stylebox("normal").get_margin(side))
	result["looks"]["normal"] = {"box": _read_box(entry, "normal"), "textColor": _rgba(color)}

func _read_button(entry: Dictionary, result: Dictionary) -> void:
	var button: Button = entry["node"]
	if button.icon == null and button.has_theme_icon("icon"):
		_issue(entry, "its theme has an icon. Images are not supported yet.")
	result["text"] = _read_text(entry, button.text, button.get_theme_font("font"), button.get_theme_font_size("font_size"), button.get_theme_constant("line_spacing"),
		button.get_theme_constant("outline_size"), button.get_theme_color("font_outline_color"), Color.TRANSPARENT)
	result["text"]["align"] = ["left", "center", "right"][button.alignment]
	result["text"]["valign"] = "center"
	var styles := ["normal", "pressed", "disabled"]
	for state: String in styles:
		var color := button.get_theme_color("font_color" if state == "normal" else "font_%s_color" % state)
		result["looks"][state] = {"box": null if button.flat else _read_box(entry, state), "textColor": _rgba(color)}
	# The runtime has one set of margins for all states.
	if button.get_theme_constant("align_to_largest_stylebox"):
		result["text"]["padding"] = SIDES.map(func(side: Side) -> float: return (styles + ["hover", "hover_pressed"]).map(func(s: String) -> float: return button.get_theme_stylebox(s).get_margin(side)).max())
		return
	result["text"]["padding"] = SIDES.map(func(side: Side) -> float: return button.get_theme_stylebox("normal").get_margin(side))
	var places := styles.map(func(state: String) -> Vector2:
		var style := button.get_theme_stylebox(state)
		var left := style.get_margin(SIDE_LEFT)
		var right := style.get_margin(SIDE_RIGHT)
		return Vector2([left, (left - right) / 2, -right][button.alignment], (style.get_margin(SIDE_TOP) - style.get_margin(SIDE_BOTTOM)) / 2))
	if places.any(func(place: Vector2) -> bool: return place.distance_to(places[0]) > 0.5):
		warnings.append("%s: its styles have different content margins. The text stays where it is in the normal state." % entry["path"])

func _read_text(entry: Dictionary, text: String, font: Font, font_size: int, spacing: float, outline: int, outline_color: Color, shadow: Color) -> Dictionary:
	if font != ThemeDB.get_default_theme().default_font:
		_issue(entry, "fonts are not supported; the mini game uses the phone's own font.")
	if shadow.a > 0.0:
		_issue(entry, "text shadows are not supported; use an outline.")
	if text.to_utf16_buffer().size() / 2 > MAX_TEXT:
		_issue(entry, "the text is longer than %d characters." % MAX_TEXT)
	if font_size > MAX_FONT_SIZE or outline > MAX_FONT_SIZE or absf(spacing) > MAX_FONT_SIZE:
		_issue(entry, "font size, outline and line spacing must be at most %d." % MAX_FONT_SIZE)
	return {"value": text, "size": font_size, "lineHeight": font.get_height(font_size), "lineSpacing": spacing, "outline": maxi(outline, 0), "outlineColor": _rgba(outline_color)}

func _read_box(entry: Dictionary, state: String) -> Variant:
	var style: StyleBox = entry["node"].get_theme_stylebox(state)
	if style is StyleBoxEmpty:
		return null
	if not style is StyleBoxFlat:
		_issue(entry, "the style \"%s\" is a %s; only StyleBoxFlat and StyleBoxEmpty are supported." % [state, style.get_class()])
		return null
	var flat: StyleBoxFlat = style
	var changed := _changed(flat, STYLE_USED)
	if not changed.is_empty():
		_issue(entry, "the style \"%s\" uses unsupported settings: %s." % [state, ", ".join(changed)])
	if SIDES.any(func(side: Side) -> bool: return flat.get_border_width(side) != flat.border_width_left) or CORNERS.any(func(corner: Corner) -> bool: return flat.get_corner_radius(corner) != flat.corner_radius_top_left):
		_issue(entry, "the style \"%s\" must have the same border width on all sides and the same radius at all corners." % state)
	return {"color": _rgba(flat.bg_color if flat.draw_center else Color(flat.bg_color, 0.0)), "radius": flat.corner_radius_top_left, "border": flat.border_width_left, "borderColor": _rgba(flat.border_color)}

## sRGB, unlike the colors of 3D content.
static func _rgba(color: Color) -> Array:
	var c := color.clamp()
	return [c.r, c.g, c.b, c.a].map(func(v: float) -> float: return snappedf(v, 0.0001))
