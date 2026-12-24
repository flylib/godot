@tool
extends EditorPlugin
## Usage: godot --headless --editor --path <project> -- <save-presets | export-dialog <file> >

func _enter_tree() -> void:
	var args := OS.get_cmdline_user_args()
	if args.has("save-presets"):
		_run.call_deferred(_save_presets)
	elif args.has("export-dialog"):
		_run.call_deferred(_export_dialog.bind(args[-1]))

func _run(job: Callable) -> void:
	await get_tree().create_timer(3.0).timeout # Let the editor finish loading.
	await job.call()
	get_tree().quit()

## Writes export_presets.cfg, as the editor does after any change in the export dialog.
func _save_presets() -> void:
	for timer in get_tree().root.find_children("*", "Timer", true, false):
		if timer.get_parent().get_class() == "EditorExport":
			timer.timeout.emit()
			print("DRIVER presets saved")

## Project > Export..., select the first preset, Export Project..., pick a file.
func _export_dialog(path: String) -> void:
	for menu: PopupMenu in get_tree().root.find_children("*", "PopupMenu", true, false):
		if menu.name == &"Project":
			for i in menu.item_count:
				if menu.get_item_text(i).trim_suffix("...").trim_suffix("…") in ["Export", "导出"]:
					menu.id_pressed.emit(menu.get_item_id(i))
	await get_tree().create_timer(0.5).timeout
	var dialog: Node = get_tree().root.find_children("*", "ProjectExportDialog", true, false)[0]
	var presets: ItemList = dialog.find_children("*", "ItemList", true, false)[0]
	presets.select(0)
	presets.item_selected.emit(0)
	await get_tree().create_timer(0.5).timeout
	for button: Button in dialog.find_children("*", "Button", true, false):
		if button.text.trim_suffix("...").trim_suffix("…") in ["Export Project", "导出项目"]:
			print("DRIVER export button enabled: ", not button.disabled)
			if button.disabled:
				return
			button.pressed.emit()
	await get_tree().create_timer(0.5).timeout
	for file_dialog in dialog.find_children("*", "EditorFileDialog", true, false):
		if file_dialog.visible:
			print("DRIVER file dialog: ", file_dialog.current_file, " ", file_dialog.filters)
			file_dialog.hide()
			file_dialog.file_selected.emit(path)
	await get_tree().create_timer(0.5).timeout
	for log: RichTextLabel in dialog.find_children("*", "RichTextLabel", true, false):
		if log.is_visible_in_tree():
			print("DRIVER result: ", log.get_parsed_text())
