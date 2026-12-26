extends Control
## Starts the film's own web server and opens the film in the browser. The film itself is in src/.

var _server := {}
var _url := ""
var _errors := ""

func _ready() -> void:
	%Open.pressed.connect(func() -> void: OS.shell_open(_url))
	var node := _find_node()
	if node.is_empty():
		_say("没有找到 Node.js 22.13 或更新的版本。\n请从 nodejs.org 安装，然后重新运行项目。")
		return
	_server = OS.execute_with_pipe(node, ["--no-warnings", ProjectSettings.globalize_path("res://film.mjs"), "--from-godot"], false)
	if _server.is_empty():
		_say("启动失败：%s" % node)

func _process(_delta: float) -> void:
	if _server.is_empty() or not _url.is_empty():
		return
	_errors += _server.stderr.get_as_text()
	var line: String = _server.stdio.get_line()
	if line.begins_with("http://"):
		_url = line.strip_edges()
		_say("影片已在浏览器里打开：\n%s\n\n改 src/ 里的代码，网页会自动刷新。\n关闭这个窗口，影片服务也会停止。" % _url)
		%Open.disabled = false
		OS.shell_open(_url)
	elif not OS.is_process_running(_server.pid):
		_say("启动失败：\n%s" % _errors)
		_server = {}

func _exit_tree() -> void:
	if not _server.is_empty():
		OS.kill(_server.pid)

func _say(text: String) -> void:
	%Message.text = text

## Apps started from the desktop often do not get the terminal's PATH, so also look in the usual places.
func _find_node() -> String:
	var home := OS.get_environment("USERPROFILE" if OS.has_feature("windows") else "HOME")
	var names := ["node", "/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node", home + "/.volta/bin/node", "C:/Program Files/nodejs/node.exe"]
	var versions := home + "/.nvm/versions/node"
	for folder in DirAccess.get_directories_at(versions) if DirAccess.dir_exists_absolute(versions) else PackedStringArray():
		names.append("%s/%s/bin/node" % [versions, folder])
	for path: String in names:
		if path.is_absolute_path() and not FileAccess.file_exists(path):
			continue
		var out := []
		if OS.execute(path, ["--version"], out) == 0:
			var version: PackedStringArray = str(out[0]).strip_edges().trim_prefix("v").split(".")
			if version.size() > 1 and version[0].to_int() * 100 + version[1].to_int() >= 2213:
				return path
	return ""
