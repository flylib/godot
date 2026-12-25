## Writes ui-godot.json and godot-<width>.png, which the UI of the runtime and what the exporter writes are compared with.
## Reads the controls on its own, not with the exporter's code. <project> is any Godot project.
##   godot --path <project> --script <this file> --windowed -- <demo/tests/fixtures/ui.tscn> <output folder>
extends SceneTree
var ui: CanvasLayer
var nodes: Array = []
func _init() -> void: run.call_deferred()
func rgba(c: Color) -> Array: return [c.r, c.g, c.b, c.a].map(func(v: float) -> float: return snappedf(v, 0.0001))
func look(style: StyleBox, color: Color) -> Dictionary:
	var f := style as StyleBoxFlat
	return {"box": null if f == null else {"color": rgba(f.bg_color), "radius": f.corner_radius_top_left, "border": f.border_width_left, "borderColor": rgba(f.border_color)}, "textColor": rgba(color)}
func rect(n: Node) -> Rect2: return n.get_global_rect() if n is Control else root.get_visible_rect()
func spec(n: Node, parent: int) -> void:
	var index := nodes.size()
	var d := {"path": "UI" if n == ui else "UI/" + str(ui.get_path_to(n)), "type": "label" if n is Label else "button" if n is Button else "box", "parent": parent, "visible": n.visible, "disabled": n is Button and n.disabled,
		"anchors": [0, 0, 1, 1], "offsets": [0, 0, 0, 0], "safeArea": false, "blocksTouch": n is Button or n is Panel or n is ColorRect, "text": null,
		"looks": {"normal": look(null, Color.WHITE), "pressed": null, "disabled": null}}
	if n is Control:
		var r := rect(n); var p := rect(n.get_parent())
		d.anchors = [n.anchor_left, n.anchor_top, n.anchor_right, n.anchor_bottom]
		d.offsets = [r.position.x - p.position.x - n.anchor_left * p.size.x, r.position.y - p.position.y - n.anchor_top * p.size.y, r.end.x - p.position.x - n.anchor_right * p.size.x, r.end.y - p.position.y - n.anchor_bottom * p.size.y]
	if n is Panel: d.looks.normal = look(n.get_theme_stylebox("panel"), Color.WHITE)
	if n is ColorRect: d.looks.normal = {"box": {"color": rgba(n.color), "radius": 0, "border": 0, "borderColor": rgba(Color.TRANSPARENT)}, "textColor": rgba(Color.WHITE)}
	if n is Label or n is Button:
		var size: int = n.get_theme_font_size("font_size")
		var s: StyleBox = n.get_theme_stylebox("normal")
		d.text = {"value": n.text, "size": size, "lineHeight": n.get_theme_font("font").get_height(size), "lineSpacing": n.get_theme_constant("line_spacing"),
			"outline": n.get_theme_constant("outline_size"), "outlineColor": rgba(n.get_theme_color("font_outline_color")),
			"align": ["left", "center", "right"][n.horizontal_alignment if n is Label else n.alignment], "valign": ["top", "center", "bottom"][n.vertical_alignment if n is Label else 1],
			"padding": [SIDE_LEFT, SIDE_TOP, SIDE_RIGHT, SIDE_BOTTOM].map(func(side: Side) -> float: return s.get_margin(side))}
		d.looks.normal = look(s, n.get_theme_color("font_color"))
		if n is Button:
			d.looks.pressed = look(n.get_theme_stylebox("pressed"), n.get_theme_color("font_pressed_color"))
			d.looks.disabled = look(n.get_theme_stylebox("disabled"), n.get_theme_color("font_disabled_color"))
	nodes.append(d)
	for c in n.get_children(): spec(c, index)
func run() -> void:
	var folder := OS.get_cmdline_user_args()[1]
	root.content_scale_mode = Window.CONTENT_SCALE_MODE_CANVAS_ITEMS; root.content_scale_aspect = Window.CONTENT_SCALE_ASPECT_EXPAND; root.content_scale_size = Vector2i(540, 960)
	root.size = Vector2i(540, 960)
	var scene: Node = load(OS.get_cmdline_user_args()[0]).instantiate()
	root.add_child(scene); ui = scene.get_node("UI")
	var rects := {}
	for s: Vector2i in [Vector2i(540, 960), Vector2i(390, 844), Vector2i(600, 800), Vector2i(844, 390)]:
		root.size = s
		for i in 6: await process_frame
		if nodes.is_empty(): spec(ui, -1)
		var found := {}
		for d: Dictionary in nodes:
			var r := rect(ui if d.path == "UI" else ui.get_node(str(d.path).trim_prefix("UI/")))
			found[d.path] = [r.position.x, r.position.y, r.size.x, r.size.y].map(func(v: float) -> float: return snappedf(v, 0.001))
		rects["%dx%d" % [s.x, s.y]] = found
		root.get_texture().get_image().save_png(folder + "/godot-%d.png" % s.x)
	FileAccess.open(folder + "/ui-godot.json", FileAccess.WRITE).store_string(JSON.stringify({"about": "Controls of a Godot 4.9-dev scene as scene.json holds them, and where Godot puts them at several window sizes.", "ui": {"size": [540, 960], "nodes": nodes}, "rects": rects}, "", false))
	quit()
