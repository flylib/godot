#!/usr/bin/env python3
"""Run the real custom Export Platform in an isolated demo copy."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import tempfile
import zipfile

NOD = "clip_AnimationPlayer_Nod"
EXPECTED = {
    "schemaVersion": 4, "runtimeVersion": "0.4.0", "entryScene": "main",
    "models": [{"id": "main", "file": "assets/main.glb"}],
    "nodes": [
        {"id": "node_Scene", "path": ".", "visible": True},
        {"id": "robot", "path": "Robot", "visible": True},
        {"id": "node_Robot_Body", "path": "Robot/Body", "visible": True},
        {"id": "node_Robot_Head", "path": "Robot/Head", "visible": True},
        {"id": "node_Robot_Head_HeadBox", "path": "Robot/Head/HeadBox", "visible": True},
        {"id": "node_Robot_Head_EyeLeft", "path": "Robot/Head/EyeLeft", "visible": True},
        {"id": "node_Robot_Head_EyeRight", "path": "Robot/Head/EyeRight", "visible": True},
        {"id": "node_Cam", "path": "Cam", "visible": True},
        {"id": "node_KeyLight", "path": "KeyLight", "visible": True},
    ],
    "camera": {"model": "main", "node": "node_Cam"},
    "clips": [{"id": NOD, "model": "main", "name": NOD, "player": "player_AnimationPlayer", "loop": "none", "autoplay": False,
               "source": "Nod", "playerPath": "AnimationPlayer"}],
    "interactions": [{"event": "tap", "target": "robot", "action": {"type": "playClip", "clip": NOD}}],
    "ui": {"size": [720, 960], "nodes": []},
}


CONTENT = {"scene.json", "manifest.json", "assets/main.glb"}
RUNTIME = {"game.js", "game/main.js", "game.json", "project.config.json", "THREE-LICENSE.txt"}
MARKER = ".wechat-lite.json"


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def parse_glb(glb):
    magic, version, length, json_size, chunk = struct.unpack_from("<5I", glb)
    require(magic == 0x46546C67 and version == 2 and length == len(glb) and chunk == 0x4E4F534A, "bad GLB header")
    return json.loads(glb[20:20 + json_size])


def inspect_zip(path, robot_x=0.0):
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        require(len(names) == len(set(names)), "duplicate ZIP entry")
        require(set(names) - {"assets/", "game/"} == CONTENT | RUNTIME | {MARKER}, "unexpected ZIP entries")
        scene = json.loads(z.read("scene.json"))
        ambient, background = scene.pop("ambientLight"), scene.pop("background")
        require(scene == EXPECTED, f"scene contract differs: {scene}")
        require(ambient["color"] == [1, 1, 1] and abs(ambient["intensity"] - 0.3 * math.pi) < 1e-5, "ambient light differs")
        require(len(background) == 3 and abs(background[2] - 0.0436) < 1e-3, "background differs")
        manifest = json.loads(z.read("manifest.json"))
        require(manifest["schemaVersion"] == 1 and len(manifest["files"]) == 2, "invalid manifest")
        require({e["path"] for e in manifest["files"]} == {"scene.json", "assets/main.glb"}, "manifest coverage")
        for e in manifest["files"]:
            b = z.read(e["path"])
            require(e["bytes"] == len(b) and e["sha256"] == hashlib.sha256(b).hexdigest(), "manifest verification failed")
        glb = z.read("assets/main.glb")
    doc = parse_glb(glb)
    require(not doc.get("images") and not doc.get("textures"), "unexpected textures")
    nodes = doc["nodes"]
    robot = [n for n in nodes if n.get("extras", {}).get("lite_id") == "robot"]
    require(len(robot) == 1, "robot lite_id lost")
    require(abs(robot[0].get("translation", [0.0])[0] - robot_x) < 1e-5, "transform re-export failed")
    cameras = [n for n in nodes if "camera" in n]
    require(len(cameras) == 1 and cameras[0]["extras"]["lite_id"] == scene["camera"]["node"], "GLB camera mismatch")
    require(doc["cameras"][cameras[0]["camera"]]["type"] == "perspective", "bad camera")
    lights = doc["extensions"]["KHR_lights_punctual"]["lights"]
    require(len(lights) == 1 and lights[0]["type"] == "directional", "directional KHR light missing")
    require(abs(lights[0].get("intensity", 1) - 0.8 * math.pi) < 1e-4, "light energy not converted")
    light_nodes = [n for n in nodes if "KHR_lights_punctual" in n.get("extensions", {})]
    require(len(light_nodes) == 1 and light_nodes[0]["extensions"]["KHR_lights_punctual"]["light"] == 0, "light node mismatch")
    require(len(doc["animations"]) == 1 and doc["animations"][0]["name"] == scene["clips"][0]["name"], "Nod missing")
    animation = doc["animations"][0]
    require(len(animation["channels"]) == 1, "wrong channel count")
    channel = animation["channels"][0]
    require(channel["target"]["path"] == "rotation" and nodes[channel["target"]["node"]]["name"] == "Head", "rotation channel lost")
    output = doc["accessors"][animation["samplers"][channel["sampler"]]["output"]]
    require(output["count"] == 3 and output["max"][0] > 0.2, "Nod rotation keys missing")
    return hashlib.sha256(glb).hexdigest(), len(glb)


def run(editor, project, env, label, arguments, success, expected=None):
    p = subprocess.run([str(editor), "--headless", "--path", str(project), *arguments],
                       env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=120)
    # The engine's own Game view prints this when an editor quits, also without this addon.
    errors = p.stdout.replace("ERROR: Plugin is not attached to debugger.", "") if "--editor" in arguments else p.stdout
    if success:
        require(p.returncode == 0 and "SCRIPT ERROR" not in errors and "ERROR:" not in errors,
                f"{label} failed ({p.returncode}):\n{p.stdout}")
    else:
        require(p.returncode != 0, f"{label} unexpectedly succeeded:\n{p.stdout}")
        for text in [expected] if isinstance(expected, str) else expected or []:
            require(text in p.stdout, f"{label}: missing \"{text}\" in:\n{p.stdout}")
    print(f"PASS {label}: exit {p.returncode}", flush=True)
    return p.stdout


def snapshot(root):
    """Every file's bytes and mtime, so untouched files can be told from rewritten ones."""
    return {p.relative_to(root).as_posix(): (p.read_bytes(), p.stat().st_mtime_ns) for p in root.rglob("*") if p.is_file()}


def make_project(demo, tmp):
    tmp.mkdir()
    project, home = tmp / "project", tmp / "home"
    home.mkdir()
    shutil.copytree(demo, project, ignore=shutil.ignore_patterns("*.uid", "*.import", "*.zip", "*.log", "__pycache__"))
    # A bare PATH: exporting must not depend on Node or any other tool.
    return project, dict(os.environ, HOME=str(home), PATH="/usr/bin:/bin")


def folder_helpers(editor, project, env):
    def export(label, path, expected=None):
        return run(editor, project, env, "folder: " + label, ["--export-release", "WeChat Lite M0", str(path)], expected is None, expected)

    def refused(label, root, expected, path=None):
        before = snapshot(root)
        export(label, path or root / "project.config.json", expected)
        require(snapshot(root) == before, f"{label}: refused export changed the folder")

    return export, refused


def test_folder(editor, demo, tmp, artifact=None):
    """Export of a DevTools project folder, and safe updates of it."""
    project, env = make_project(demo, tmp)
    fixture = project / "scenes" / "robot.tscn"
    original = fixture.read_text()

    def move_robot(x):
        fixture.write_text(original.replace('metadata/extras = {"lite_id": "robot"}', f'position = Vector3({x}, 0, 0)\nmetadata/extras = {{"lite_id": "robot"}}'))

    export, refused = folder_helpers(editor, project, env)

    # The dialog proposes "<project name>.json"; only its folder matters.
    out = tmp / "wechat"
    out.mkdir()
    (out / ".DS_Store").write_bytes(b"finder")
    export("first export", out / "My Game.json")
    first = snapshot(out)
    require(set(first) == CONTENT | RUNTIME | {MARKER, ".DS_Store"}, f"unexpected files: {sorted(first)}")
    template = project / "addons/wechat_lite/template"
    for name in RUNTIME - {"project.config.json"}:
        require(first[name][0] == (template / name).read_bytes(), f"{name} differs from the template")
    config = json.loads(first["project.config.json"][0])
    require(config == {**json.loads((template / "project.config.json").read_text()), "projectname": "Three.js MiniGame M0"}, f"default config differs: {config}")
    if artifact:
        shutil.copytree(out, artifact)

    archive = tmp / "same.zip"
    export("ZIP of the same scene", archive)
    with zipfile.ZipFile(archive) as z:
        for name in CONTENT | RUNTIME | {MARKER}:
            require(z.read(name) == first[name][0], f"repeat export differs: {name}")
    print("PASS folder: repeat export is byte-identical per file", flush=True)

    # What DevTools and a developer leave behind.
    config = json.loads(first["project.config.json"][0])
    config.update(appid="wx0123456789abcdef", condition={}, editorSetting={"tabSize": 2})
    (out / "project.config.json").write_text(json.dumps(config))
    (out / "project.private.config.json").write_text('{"projectname": "mine"}')
    (out / "notes.txt").write_text("keep me")
    before = snapshot(out)
    export("unchanged scene", out / "project.config.json")
    require(snapshot(out) == before, "unchanged re-export rewrote files")

    move_robot(0.15)
    export("changed scene", out / "project.config.json")
    after = snapshot(out)
    changed = {name for name in after if after[name] != before.get(name)}
    require(set(after) == set(before) and changed == {"assets/main.glb", "manifest.json", MARKER}, f"unexpected changes: {changed}")
    print("PASS folder: update touches only changed files; DevTools and user files kept", flush=True)

    def nod_values():
        glb = (out / "assets/main.glb").read_bytes()
        doc = parse_glb(glb)
        binary = glb[28 + struct.unpack_from("<I", glb, 12)[0]:] # After the header, the JSON chunk and the next chunk's header.
        sampler = doc["animations"][0]["samplers"][0]
        accessor = doc["accessors"][sampler["output"]]
        view = doc["bufferViews"][accessor["bufferView"]]
        start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        return struct.unpack_from(f"<{accessor['count'] * 4}f", binary, start)

    nod = "0.4, 1, 0.258819, 0, 0, 0.965926"
    require(original.count(nod) == 1 and abs(max(nod_values()[0::4]) - 0.258819) < 1e-4, "unexpected nod animation")
    fixture.write_text(original.replace(nod, "0.4, 1, 0.382683, 0, 0, 0.92388"))
    export("changed animation", out / "project.config.json")
    require(abs(max(nod_values()[0::4]) - 0.382683) < 1e-4, f"animation change not exported: {nod_values()}")

    move_robot(0.3)
    (out / "game.js").write_text("// edited by hand")
    refused("hand-edited file", out, "were edited, or a previous export was interrupted: game.js")
    (out / "game.js").unlink()
    export("deleted file is restored", out / "project.config.json")
    require((out / "game.js").read_bytes() == first["game.js"][0], "game.js not restored")

    # Pretend an older export left another scene.json and an extra model.
    def pretend_older(names):
        marker = json.loads((out / MARKER).read_text())
        for name, data in names.items():
            (out / name).write_bytes(data)
            marker["files"] = [f for f in marker["files"] if f["path"] != name] + [{"path": name, "sha256": hashlib.sha256(data).hexdigest()}]
        (out / MARKER).write_text(json.dumps(marker))

    pretend_older({"scene.json": b"{}", "assets/old.glb": b"old"})
    move_robot(0.45)
    (out / "assets").chmod(0o555)
    try:
        refused("failure on the first swap", out, "The previous export was restored")
        pretend = json.loads((out / MARKER).read_text())
        pretend["files"] = [f for f in pretend["files"] if f["path"] != "assets/old.glb"]
        (out / MARKER).write_text(json.dumps(pretend))
        # scene.json is swapped first, then the model fails: scene.json must come back.
        refused("failure halfway is rolled back", out, "Unable to replace assets/main.glb")
    finally:
        (out / "assets").chmod(0o755)
    pretend_older({"assets/old.glb": b"old"})
    export("stale file is removed", out / "project.config.json")
    require(not (out / "assets/old.glb").exists() and (out / "scene.json").read_bytes() == first["scene.json"][0], "update incomplete")
    require((out / "notes.txt").read_text() == "keep me", "user file changed")

    good_marker = (out / MARKER).read_bytes()
    (tmp / "victim").write_bytes(b"x")
    (out / MARKER).write_text(json.dumps({"tool": "godot-wechat-lite", "schemaVersion": 1, "files": [{"path": "../victim", "sha256": hashlib.sha256(b"x").hexdigest()}]}))
    refused("marker path traversal", out, "has an invalid entry")
    require((tmp / "victim").exists(), "file outside the output was removed")
    (out / MARKER).write_bytes(good_marker)

    require(not list(tmp.glob(".*wechat-lite-tmp*")), "staging folder left behind")


def test_settings(editor, demo, tmp):
    """Preset fields: validation, first export, and careful updates of a project that DevTools and the user changed."""
    project, env = make_project(demo, tmp)
    presets = project / "export_presets.cfg"
    original = presets.read_text()
    export, refused = folder_helpers(editor, project, env)

    def preset(*lines, entry="res://scenes/robot.tscn"):
        presets.write_text(original.replace('scene/entry="res://scenes/robot.tscn"', "\n".join([f'scene/entry="{entry}"', *lines])))

    out = tmp / "settings"
    out.mkdir()
    preset('project/name="%s"' % ("x" * 65), 'project/app_id="touristappid"', "project/orientation=2", "package/max_size_mib=0.0", entry="res://missing.tscn")
    refused("invalid settings, all reported", out, ["Choose a saved .tscn scene", "Project > Name must be", "Project > App ID must be", "Project > Orientation must be", "Package > Max Size must be"])
    preset("package/max_size_mib=0.5")
    refused("over the size budget", out, "Package > Max Size allows 0.50 MiB")

    name = '我的 \\"小游戏\\"'
    preset(f'project/name="{name}"', 'project/app_id="wx0123456789abcdef"', "project/orientation=1", "package/max_size_mib=8.0")
    export("settings in a new project", out / "x.json")
    config = json.loads((out / "project.config.json").read_text())
    require((config["projectname"], config["appid"], config["isGameTourist"]) == ('我的 "小游戏"', "wx0123456789abcdef", False), f"settings not written: {config}")
    require(json.loads((out / "game.json").read_text()) == {"deviceOrientation": "landscape", "showStatusBar": False}, "orientation not written")

    # Odd but valid JSON, as a user may leave it: only the two values may change, wherever else their names appear.
    text = """{"compileType":"game",  "note": "\\"appid\\": \\"no\\", {[", "list":[{"appid":"nested"}, -1, 2.50],
\t"appid" : "wxffffffffffffffff" ,"editorSetting": {"tabSize": 2, "projectname": "nested"}, "big": 12345678901234567890
}"""
    (out / "project.config.json").write_text(text)
    private = '{"projectname": "mine", "appid": "wx1111111111111111"}'
    (out / "project.private.config.json").write_text(private)
    log = export("settings in an edited project", out / "x.json")
    changed = (out / "project.config.json").read_text()
    require(changed == text.replace("wxffffffffffffffff", "wx0123456789abcdef").replace("{", '{\n  "isGameTourist": false,\n  "projectname": "%s",' % name, 1), f"unexpected edit:\n{changed}")
    require('sets projectname to "mine"' in log and 'sets appid to "wx1111111111111111"' in log, "no warning about the private config")
    require((out / "project.private.config.json").read_text() == private, "private config changed")

    before = snapshot(out)
    export("settings already applied", out / "x.json")
    require(snapshot(out) == before, "unchanged settings rewrote files")
    preset()
    export("empty settings keep the project's own", out / "x.json")
    after = snapshot(out)
    require({n for n in after if after[n] != before[n]} == {"game.json", MARKER}, "empty settings changed the config")

    (out / "project.config.json").write_text('{"compileType": "miniprogram"}')
    refused("not a mini game project", out, "is not a mini game project file")


def test_folder_refusals(editor, demo, tmp):
    """Output locations that must be rejected without touching anything."""
    project, env = make_project(demo, tmp)
    export, refused = folder_helpers(editor, project, env)

    foreign = tmp / "foreign"
    foreign.mkdir()
    (foreign / "photo.txt").write_text("mine")
    refused("folder with other files", foreign, "is not empty and was not created by this exporter (found photo.txt)")

    inside = project / "exported"
    inside.mkdir()
    refused("output inside the project", inside, "must be outside the Godot project")
    refused("ZIP inside the project", inside, "must be outside the Godot project", inside / "x.zip")
    (tmp / "link").symlink_to(inside)
    refused("link into the project", inside, "must be outside the Godot project", tmp / "link" / "x.json")
    inside.rmdir()
    export("missing folder", tmp / "missing" / "x.json", "The output folder does not exist")
    export("unknown file type", tmp / "x.txt", "Select a .json file name")

    relative = tmp / "relative"
    relative.mkdir()
    export("path relative to the project", "../relative/x.json")
    require((relative / "game.js").exists(), "relative export path not honoured")

    (project / "addons/wechat_lite/template/game.js").write_text("// damaged")
    empty = tmp / "empty"
    empty.mkdir()
    refused("damaged runtime template", empty, "template file is missing or damaged: game.js")
    require(not list(tmp.glob(".*wechat-lite-tmp*")), "staging folder left behind")


def test_scene_refusals(editor, demo, tmp):
    """Unsupported scene content fails with a reason and leaves no output."""
    project, env = make_project(demo, tmp)
    fixture = project / "scenes" / "robot.tscn"
    original = fixture.read_text()

    def export(label, path, success, expected=None):
        run(editor, project, env, label, ["--export-release", "WeChat Lite M0", str(path)], success, expected)
        require(path.exists() == success, f"{label}: wrong artifact state")

    def with_script(name):
        text = original.replace("[ext_resource", f'[ext_resource type="Script" path="res://scenes/{name}" id="9_bad"]\n[ext_resource', 1)
        return text.replace('metadata/extras = {"lite_id": "robot"}', 'script = ExtResource("9_bad")\nmetadata/extras = {"lite_id": "robot"}')

    ran = tmp / "tool-script-ran"
    (fixture.parent / "plain.gd").write_text("extends Node3D\n")
    (fixture.parent / "tool.gd").write_text(f'@tool\nextends Node3D\nfunc _init() -> void:\n\tFileAccess.open("{ran}", FileAccess.WRITE)\n')

    method = original.replace('tracks/0/type = "rotation_3d"', 'tracks/0/type = "method"')
    method = re.sub(r"tracks/0/keys = [^\n]+", 'tracks/0/keys = {"times": PackedFloat32Array(0.1), "transitions": PackedFloat32Array(1), "values": [{"args": [], "method": &"hide"}]}', method)

    # Everything wrong with a scene is reported in one go, with the node to fix.
    many = with_script("plain.gd")
    many = many.replace("roughness = 0.7", 'roughness = 0.7\nmetallic_specular = 0.8\nalbedo_texture = SubResource("tex")')
    many = many.replace("[sub_resource", '[sub_resource type="GradientTexture2D" id="tex"]\n\n[sub_resource', 1)
    many = many.replace("light_energy = 0.8", "light_energy = 0.8\nshadow_enabled = true").replace("current = true\n", "projection = 1\n")
    many = many.replace("ambient_light_source = 2", "ambient_light_source = 3").replace("position = Vector3(0, 1.16, 0)", 'position = Vector3(0, 1.16, 0)\nmetadata/extras = {"lite_id": "robot"}')
    many += """
[node name="Panel" type="Sprite2D" parent="."]

[node name="Cam2" type="Camera3D" parent="."]

[connection signal="visibility_changed" from="Robot" to="Cam" method="hide"]
"""
    reasons = [
        "Robot: script plain.gd is not supported",
        "Robot: signal connection \"visibility_changed\" is not supported",
        "Robot/Body: material 0 uses textures, which are not supported yet: albedo_texture",
        "Robot/Body: material 0 uses unsupported settings: metallic_specular",
        "KeyLight: shadows are not supported",
        "Cam: only perspective cameras are supported",
        "Panel: node type Sprite2D is not supported",
        "The scene has 2 cameras; enable Current on exactly one",
        "WorldEnvironment: ambient light from the sky is not supported",
        "Robot/Head: lite_id \"robot\" is already used by Robot",
    ]
    second_player = original + '\n[node name="Other" type="AnimationPlayer" parent="."]\nlibraries = {&"": SubResource("AnimationLibrary_robot")}\n'
    negatives = [
        ("all problems at once", many, reasons),
        ("tool script is not run", with_script("tool.gd"), "Robot: script tool.gd is not supported"),
        ("Call Method track", method, 'AnimationPlayer: animation "Nod", track "Robot/Head": only position, rotation and scale tracks'),
        ("missing clip", original.replace('{&"Nod"', '{&"Wave"'), 'Robot/OnTap: animation "Nod" was not found'),
        ("ambiguous clip", second_player, 'Robot/OnTap: several AnimationPlayers have "Nod"; set Player'),
        ("track target missing", original.replace('NodePath("Robot/Head")', 'NodePath("Robot/Neck")'), "the target is missing"),
    ]
    for i, (label, content, reason) in enumerate(negatives):
        fixture.write_text(content)
        export(label, tmp / f"negative-{i}.zip", False, reason)
    require(not ran.exists(), "a @tool script ran during export")

    fixture.write_text(second_player.replace('clip = &"Nod"', 'clip = &"Nod"\nplayer = NodePath("../../Other")'))
    export("explicit player", tmp / "explicit.zip", True)
    with zipfile.ZipFile(tmp / "explicit.zip") as z:
        require(json.loads(z.read("scene.json"))["interactions"][0]["action"]["clip"] == "clip_Other_Nod", "Player not honoured")


def test_every_refusal(editor, demo, tmp):
    """One example of every unsupported kind of content; each must be named with its node."""
    project, env = make_project(demo, tmp)
    presets = project / "export_presets.cfg"
    run(editor, project, env, "refusals: scene", ["--script", str(project / "tests/fixtures/make_refused.gd")], True)
    robot = (project / "scenes/robot.tscn").read_text()
    presets.write_text(presets.read_text().replace("robot.tscn", "refused.tscn"))
    entry = project / "scenes/refused.tscn"

    def refuse(label, expected):
        run(editor, project, env, "refusals: " + label, ["--export-release", "WeChat Lite M0", str(tmp / "x.zip")], False, expected)
        require(not (tmp / "x.zip").exists(), f"{label}: output written")

    refuse("every kind at once", [
        "Cam: Keep Aspect must be Keep Height, and H/V Offset must be 0", "Cam: camera environment, attributes",
        "TopLevel: Top Level is not supported", "Negative: negative lights", "SkyLight: a sky-only light",
        "Environment: the background must be", "Environment: a WorldEnvironment cannot have children", "Environment2: only one WorldEnvironment",
        "Skeleton: a Skeleton3D must have an identity transform", "Skeleton/Attachment: only plain BoneAttachment3D",
        "Ribbon: mesh type RibbonTrailMesh", "Morph: blend shapes", "EightWeights: surface 0 uses 8 bone weights",
        "VertexColors: material 0 ignores the mesh's vertex colors", "Overlay: material overlay", "Shader: material 0 is a ShaderMaterial",
        "Hash: material 0 uses an unsupported transparency mode", "Front: material 0 uses front-face culling",
        "PerVertex: material 0 uses per-vertex shading", "Rim: material 0 uses unsupported settings: rim_enabled",
        "Player: Speed Scale must be 1", 'Player: animation "good": Next animations',
        'track "Negative:light_color": only position, rotation and scale', 'track "Skeleton:position": a Skeleton3D cannot be animated itself',
        'track "Skeleton:tail": the bone does not exist', 'track "TopLevel": compressed tracks', "LostRoot: the Root Node does not exist",
        "Skeleton/TapBone: a LiteInteraction must be a child of", 'TopLevel/TapNothing: "TopLevel" has no mesh to tap',
        'Rim/TapAgain: "Rim" already has a tap interaction', "Hash/TapParent: a LiteInteraction cannot have children",
        'Front: the "extras" metadata must be a Dictionary', "Overlay: lite_id must start with a letter"])
    root = '[node name="Scene" type="Node3D"]'
    # Without this check Godot would load the box without its material, and a gray box would be exported.
    (project / "scenes/nested.tscn").write_text('[gd_scene format=3]\n\n[ext_resource type="Material" path="res://gone.tres" id="1"]\n\n[sub_resource type="BoxMesh" id="b"]\n\n'
        '[node name="Box" type="MeshInstance3D"]\nmesh = SubResource("b")\nsurface_material_override/0 = ExtResource("1")\n')
    for label, content, expected in [
        ("hidden root", robot.replace(root, root + "\nvisible = false"), "Scene: the root node is hidden"),
        ("2D root", '[gd_scene format=3]\n\n[node name="Flat" type="Node2D"]\n', "Flat: the root node must be a Node3D, not Node2D"),
        ("no camera", '[gd_scene format=3]\n\n' + root + "\n", "The scene needs a visible Camera3D"),
        ("missing files, also in a nested scene", '[gd_scene format=3]\n\n[ext_resource type="PackedScene" path="res://models/gone.glb" id="1"]\n'
            '[ext_resource type="PackedScene" path="res://scenes/nested.tscn" id="2"]\n\n' + root
            + '\n\n[node name="A" parent="." instance=ExtResource("1")]\n\n[node name="B" parent="." instance=ExtResource("2")]\n',
            ["res://scenes/refused.tscn: the file res://models/gone.glb is missing", "res://scenes/nested.tscn: the file res://gone.tres is missing"]),
    ]:
        entry.write_text(content)
        refuse(label, expected)


def test_editor(editor, demo, tmp):
    """What happens in the editor itself: the export dialog, and presets when the plugin is off."""
    project, env = make_project(demo, tmp)
    shutil.copytree(project / "tests/fixtures/editor_driver", project / "addons/editor_driver")
    settings, presets = project / "project.godot", project / "export_presets.cfg"
    lite, driver = '"res://addons/wechat_lite/plugin.cfg"', '"res://addons/editor_driver/plugin.cfg"'
    both = settings.read_text().replace(lite, f"{lite}, {driver}")
    settings.write_text(both)
    web = """
[preset.1]

name="Web"
platform="Web"
export_filter="all_resources"
include_filter=""
exclude_filter=""
export_path=""

[preset.1.options]

variant/extensions_support=false
"""
    presets.write_text(presets.read_text() + 'project/name="Kept"\nproject/orientation=1\n' + web)

    out = tmp / "dialog"
    out.mkdir()
    log = run(editor, project, env, "editor: export dialog", ["--editor", "--", "export-dialog", str(out / "My Game.json")], True)
    require("DRIVER export button enabled: true" in log and "*.json" in log and "DRIVER result" in log, f"dialog did not finish:\n{log}")
    require(CONTENT | RUNTIME | {MARKER} == set(snapshot(out)), "dialog export is incomplete")
    require(json.loads((out / "project.config.json").read_text())["projectname"] == "Kept", "preset fields ignored by the dialog")
    print("PASS editor: Export Project button writes the project", flush=True)

    def save(label):
        log = run(editor, project, env, "editor: " + label, ["--editor", "--", "save-presets"], True)
        require("DRIVER presets saved" in log, f"{label}: presets not saved")
        return presets.read_text()

    good = save("save presets with the plugin on")
    require('platform="WeChat Lite"' in good and 'platform="Web"' in good and 'project/name="Kept"' in good, f"presets damaged:\n{good}")
    settings.write_text(both.replace(f"{lite}, ", ""))
    lost = save("save presets with the plugin off")
    # If Godot starts keeping unknown presets, this fails: drop the recovery advice from the README then.
    require('platform="WeChat Lite"' not in lost and 'platform="Web"' in lost, f"unexpected presets:\n{lost}")
    settings.write_text(both)
    presets.write_text(good)
    again = tmp / "again"
    again.mkdir()
    run(editor, project, env, "editor: preset restored from the saved file", ["--export-release", "WeChat Lite M0", str(again / "x.json")], True)
    require(json.loads((again / "project.config.json").read_text())["projectname"] == "Kept", "restored preset differs")

    # The full Web export needs export templates; its resource pack does not.
    packs = {}
    for state, content in [("on", both), ("off", both.replace(f"{lite}, ", ""))]:
        settings.write_text(content)
        pack = tmp / f"web-{state}.zip"
        run(editor, project, env, f"editor: Web resource pack, plugin {state}", ["--export-pack", "Web", str(pack)], True)
        with zipfile.ZipFile(pack) as z:
            packs[state] = {n: z.read(n) for n in z.namelist() if n not in ("project.binary",)}
    require(packs["on"] == packs["off"], f"plugin changes the Web pack: {[n for n in packs['on'].keys() | packs['off'].keys() if packs['on'].get(n) != packs['off'].get(n)]}")
    require(any("robot" in n for n in packs["on"]) and not any("wechat_lite/template" in n for n in packs["on"]), "runtime template leaks into the Web pack")
    print("PASS editor: Web resource pack is the same with the plugin on or off, without the runtime template", flush=True)


def test_showcase(editor, demo, tmp, artifact=None):
    """Any node names, two instances of a skinned model, several animations, and lights, as in a normal project."""
    project, env = make_project(demo, tmp)
    fixtures = project / "tests/fixtures"
    run(editor, project, env, "showcase: skinned model", ["--script", str(fixtures / "make_bot.gd")], True)
    shutil.copy(fixtures / "showcase.tscn", project / "scenes/showcase.tscn")
    presets = project / "export_presets.cfg"
    presets.write_text(presets.read_text().replace("res://scenes/robot.tscn", "res://scenes/showcase.tscn"))
    run(editor, project, env, "showcase: import", ["--editor", "--import"], True)
    out = tmp / "showcase"
    out.mkdir()
    log = run(editor, project, env, "showcase: export", ["--export-release", "WeChat Lite M0", str(out / "x.json")], True)
    require("Secret: hidden. It is exported, but stays hidden until game code shows it" in log, "no warning about the hidden node")

    scene = json.loads((out / "scene.json").read_text())
    doc = parse_glb((out / "assets/main.glb").read_bytes())
    require({(i["target"], i["action"]["clip"]) for i in scene["interactions"]} == {
        ("bot_left", "clip_BotLeft_AnimationPlayer_Nod"), ("bot_right", "clip_BotRight_AnimationPlayer_Nod"), ("coin", "clip_Props_extra_bounce")},
        "each instance must play its own animation")
    clips = {c["id"]: (c["loop"], c["autoplay"]) for c in scene["clips"]}
    require(len(clips) == 8 and clips["clip_Props_spin"] == ("linear", True) and clips["clip_Props_extra_bounce"] == ("pingpong", False)
            and clips["clip_BotLeft_AnimationPlayer_Idle"] == ("linear", False), f"clips differ: {clips}")
    require({a["name"] for a in doc["animations"]} == set(clips), "GLB animations differ from scene.json")
    require(len(doc["skins"]) == 2 and sum("skin" in n for n in doc["nodes"]) == 2, "skins lost")
    require(sorted(l["type"] for l in doc["extensions"]["KHR_lights_punctual"]["lights"]) == ["directional", "point", "spot"], "lights differ")
    ids = [n["extras"]["lite_id"] for n in doc["nodes"] if "lite_id" in n.get("extras", {})]
    require(sorted(ids) == sorted(n["id"] for n in scene["nodes"]), "scene.json and the GLB list different nodes")
    paths = {n["path"]: n["visible"] for n in scene["nodes"]}
    require([p for p, visible in paths.items() if not visible] == ["Secret"], f"visibility differs: {paths}")
    require({"BotLeft/Skeleton3D/Body", "BotRight/Skeleton3D/head/Hat", "升降台/Lift"} <= set(paths) and "BotLeft/Skeleton3D" not in paths, f"paths differ: {paths}")
    require("KHR_node_visibility" not in doc["extensionsUsed"], "unexpected visibility extension")
    bounce = next(c for c in scene["clips"] if c["id"] == "clip_Props_extra_bounce")
    require((bounce["source"], bounce["playerPath"]) == ("extra/bounce", "Props"), f"clip source differs: {bounce}")
    modes = sorted((m["alphaMode"], m.get("doubleSided", False)) for m in doc["materials"] if m.get("alphaMode", "OPAQUE") != "OPAQUE")
    require(modes == [("BLEND", False), ("MASK", True)], f"transparency differs: {modes}")
    # Linear light emitted by the ball, and the gray of a mesh without material, as the Compatibility renderer computes them.
    linear = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    glow = [m for m in doc["materials"] if "emissiveFactor" in m]
    strength = glow[0]["extensions"]["KHR_materials_emissive_strength"]["emissiveStrength"]
    require(len(glow) == 1 and all(abs(f * strength - linear(c * 1.5)) < 2e-3 for f, c in zip(glow[0]["emissiveFactor"], (0.1, 0.8, 0.3))), f"emission differs: {glow}")
    grays = [m["pbrMetallicRoughness"] for m in doc["materials"] if abs(m["pbrMetallicRoughness"]["metallicFactor"] - 0.2) < 1e-6]
    require(len(grays) == 1 and abs(grays[0]["baseColorFactor"][0] - linear(0.6)) < 1e-3, "default material differs")
    poses = tmp / "showcase.poses.json"
    run(editor, project, env, "showcase: reference poses", ["--script", str(fixtures / "dump_poses.gd"), "--", str(poses)], True)
    require(len(json.loads(poses.read_text())) == 50, "reference poses missing")
    if artifact:
        shutil.copytree(out, artifact)
        shutil.copy(poses, f"{artifact}.poses.json")


def test_hidden(editor, demo, tmp):
    """What is hidden in Godot is exported and marked, wherever it is in the tree."""
    project, env = make_project(demo, tmp)
    entry = project / "scenes/robot.tscn"
    scene = """[gd_scene format=3]

[ext_resource type="Script" path="res://addons/wechat_lite/lite_interaction.gd" id="1"]

[sub_resource type="BoxMesh" id="box"]

[sub_resource type="Animation" id="move"]
length = 1.0
tracks/0/type = "position_3d"
tracks/0/path = NodePath("Group/Child")
tracks/0/interp = 1
tracks/0/keys = PackedFloat32Array(0, 1, 0, 0, 0, 1, 1, 0, 1, 0)

[sub_resource type="AnimationLibrary" id="library"]
_data = {&"move": SubResource("move")}

[node name="Root" type="Node3D"]

[node name="Cam" type="Camera3D" parent="."]

[node name="Seen" type="MeshInstance3D" parent="."]
mesh = SubResource("box")

[node name="Group" type="Node3D" parent="."]
visible = false

[node name="Child" type="MeshInstance3D" parent="Group"]
mesh = SubResource("box")

[node name="Tap" type="Node" parent="Group"]
script = ExtResource("1")
clip = &"move"

[node name="SpareCam" type="Camera3D" parent="Group"]
current = true

[node name="Skeleton" type="Skeleton3D" parent="."]
visible = false
bones/0/name = "bone"
bones/0/parent = -1
bones/0/rest = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)
bones/0/enabled = true
bones/0/position = Vector3(0, 0, 0)
bones/0/rotation = Quaternion(0, 0, 0, 1)
bones/0/scale = Vector3(1, 1, 1)

[node name="Slot" type="BoneAttachment3D" parent="Skeleton"]
bone_name = "bone"
bone_idx = 0

[node name="Hat" type="MeshInstance3D" parent="Skeleton/Slot"]
mesh = SubResource("box")

[node name="Brim" type="MeshInstance3D" parent="Skeleton/Slot/Hat"]
mesh = SubResource("box")

[node name="Player" type="AnimationPlayer" parent="."]
libraries = {&"": SubResource("library")}
"""
    entry.write_text(scene)
    out = tmp / "hidden.zip"
    log = run(editor, project, env, "hidden: export", ["--export-release", "WeChat Lite M0", str(out)], True)
    require("Group: hidden. It is exported" in log and "Skeleton: hidden. It is exported" in log and "Hat: hidden" not in log, "warnings differ")
    with zipfile.ZipFile(out) as z:
        result = json.loads(z.read("scene.json"))
    require({n["path"]: n["visible"] for n in result["nodes"]} == {".": True, "Cam": True, "Seen": True, "Group": False, "Group/Child": True,
            "Group/SpareCam": True, "Skeleton/Slot/Hat": False, "Skeleton/Slot/Hat/Brim": True}, f"visibility differs: {result['nodes']}")
    require(result["camera"]["node"] == "node_Cam", "a hidden camera was chosen")
    require(len(result["interactions"]) == 1 and [c["source"] for c in result["clips"]] == ["move"], "a hidden tap target or its animation was dropped")
    entry.write_text(scene.replace('[node name="Child" type="MeshInstance3D" parent="Group"]', '[node name="Child" type="CSGBox3D" parent="Group"]').replace('mesh = SubResource("box")\n\n[node name="Tap"', '\n[node name="Tap"'))
    run(editor, project, env, "hidden: unsupported content is still refused", ["--export-release", "WeChat Lite M0", str(tmp / "x.zip")], False, "Group/Child: node type CSGBox3D is not supported")


def close(a, b, at="ui"):
    """Compares two JSON values; numbers may differ a little."""
    if isinstance(a, dict) and isinstance(b, dict):
        require(a.keys() == b.keys(), f"{at}: {a.keys()} is not {b.keys()}")
        for key in a:
            close(a[key], b[key], f"{at}.{key}")
    elif isinstance(a, list) and isinstance(b, list):
        require(len(a) == len(b), f"{at}: {a} is not {b}")
        for i, pair in enumerate(zip(a, b)):
            close(*pair, f"{at}[{i}]")
    elif type(a) in (int, float) and type(b) in (int, float):
        # Fallback fonts for Chinese differ between systems, and with them the height of a label.
        require(abs(a - b) <= (4 if ".offsets" in at else 0.002), f"{at}: {a} is not {b}")
    else:
        require(a == b, f"{at}: {a!r} is not {b!r}")


UI_THEME = """[gd_resource type="Theme" format=3]

[sub_resource type="StyleBoxFlat" id="button"]
content_margin_left = 30.0
bg_color = Color(0, 0, 1, 1)

[resource]
Big/base_type = &"Label"
Big/font_sizes/font_size = 48
Button/styles/normal = SubResource("button")
Label/colors/font_color = Color(1, 0, 0, 1)
"""
UI_SCENE = """[gd_scene format=3]

[ext_resource type="Script" path="res://addons/wechat_lite/lite_safe_area.gd" id="safe"]
[ext_resource type="PackedScene" path="res://scenes/popup.tscn" id="popup"]

[sub_resource type="LabelSettings" id="settings"]
line_spacing = 2.0
paragraph_spacing = 4.0
font_size = 30
font_color = Color(0, 1, 0, 1)
outline_size = 6
outline_color = Color(0, 0, 0, 0.5)

[sub_resource type="StyleBoxFlat" id="frame"]
draw_center = false
border_width_left = 2
border_width_top = 2
border_width_right = 2
border_width_bottom = 2

[sub_resource type="StyleBoxEmpty" id="empty"]

[sub_resource type="Theme" id="own"]
Button/colors/font_color = Color(1, 1, 0, 1)

[node name="Main" type="Node3D"]

[node name="Cam" type="Camera3D" parent="."]

[node name="Top" type="CanvasLayer" parent="."]
layer = 5

[node name="Cover" type="ColorRect" parent="Top"]
anchors_preset = 15
anchor_right = 1.0
anchor_bottom = 1.0
mouse_filter = 1
color = Color(0, 0, 0, 0.5)

[node name="Hud" type="CanvasLayer" parent="."]

[node name="Safe" type="Control" parent="Hud"]
layout_mode = 3
anchors_preset = 15
anchor_right = 1.0
anchor_bottom = 1.0
script = ExtResource("safe")

[node name="Score" type="Label" parent="Hud/Safe"]
offset_right = 100.0
offset_bottom = 100.0
mouse_filter = 0
text = "1\n2"
label_settings = SubResource("settings")

[node name="Above" type="CanvasLayer" parent="Hud/Safe"]
layer = 9

[node name="Name" type="Label" parent="Hud/Safe/Above"]
theme_type_variation = &"Big"
text = "x"

[node name="Wide" type="Label" parent="Hud"]
anchor_left = 0.5
anchor_right = 0.5
offset_left = -5.0
offset_right = 5.0
grow_horizontal = 2
text = "wider than ten"

[node name="Hidden" type="Panel" parent="Hud"]
visible = false
offset_right = 50.0
offset_bottom = 50.0
theme_override_styles/panel = SubResource("frame")

[node name="Themed" type="Button" parent="Hud"]
offset_right = 200.0
offset_bottom = 80.0
theme = SubResource("own")
text = "Go"

[node name="Bare" type="Button" parent="Hud"]
offset_right = 200.0
offset_bottom = 80.0
mouse_filter = 2
theme_override_styles/normal = SubResource("empty")
theme_override_styles/pressed = SubResource("empty")
theme_override_styles/disabled = SubResource("empty")
flat = true

[node name="Loose" type="Label" parent="."]
offset_right = 40.0
text = "3"

[node name="Popup" parent="." instance=ExtResource("popup")]
"""
UI_POPUP = """[gd_scene format=3]

[node name="Popup" type="CanvasLayer"]

[node name="Ok" type="Button" parent="."]
offset_right = 90.0
offset_bottom = 40.0
text = "OK"
"""


def test_ui(editor, demo, tmp, artifact=None):
    """Controls: the same as Godot shows, with themes and layers, and a reason for everything that cannot be shown."""
    project, env = make_project(demo, tmp)
    settings, presets = project / "project.godot", project / "export_presets.cfg"
    entry = project / "scenes/ui.tscn"
    shutil.copy(project / "tests/fixtures/ui.tscn", entry)
    presets.write_text(presets.read_text().replace("robot.tscn", "ui.tscn"))
    plain = settings.read_text().replace("viewport_width=720", "viewport_width=540")
    stretch = plain.replace("viewport_height=960", 'viewport_height=960\nwindow/stretch/mode="canvas_items"\nwindow/stretch/aspect="expand"')

    def export(label, name):
        out = tmp / name
        out.mkdir()
        log = run(editor, project, env, "ui: " + label, ["--export-release", "WeChat Lite M0", str(out / "x.json")], True)
        scene = json.loads((out / "scene.json").read_text())
        require([n["path"] for n in scene["nodes"]] == [".", "Cam"], f"the UI is among the 3D nodes: {scene['nodes']}")
        doc = parse_glb((out / "assets/main.glb").read_bytes())
        require(len(doc["nodes"]) == 2, f"the UI is in the model: {doc['nodes']}")
        return log, scene["ui"], out

    settings.write_text(stretch)
    log, ui, out = export("same as Godot", "reference")
    require("WeChat Lite warning" not in log, f"unexpected warnings:\n{log}")
    close(ui, json.loads((demo.parents[0] / "ui-godot.json").read_text())["ui"])
    if artifact:
        shutil.copytree(out, artifact)

    write(project, {"theme.tres": UI_THEME, "scenes/popup.tscn": UI_POPUP, "scenes/ui.tscn": UI_SCENE})
    settings.write_text(plain + '\n[gui]\ntheme/custom="res://theme.tres"\n')
    presets.write_text(presets.read_text() + "project/orientation=1\n")
    log, ui, _ = export("themes and layers", "rich")
    for text in ["set Display > Window > Stretch to Mode canvas_items", "The UI is made for a portrait window of 540 x 960, but Project > Orientation is landscape",
                 "Hud/Hidden: hidden. It is exported", "Hud/Themed: its styles have different content margins"]:
        require(text in log, f"missing warning \"{text}\" in:\n{log}")
    nodes = {n["path"]: n for n in ui["nodes"]}
    order = ["Loose", "Hud", "Hud/Safe", "Hud/Safe/Score", "Hud/Wide", "Hud/Hidden", "Hud/Themed", "Hud/Bare", "Popup", "Popup/Ok", "Top", "Top/Cover", "Hud/Safe/Above", "Hud/Safe/Above/Name"]
    require(list(nodes) == order, f"drawing order differs: {list(nodes)}")
    require([order[n["parent"]] if n["parent"] >= 0 else "" for n in ui["nodes"]] == ["", "", "Hud", "Hud/Safe", "Hud", "Hud", "Hud", "Hud", "", "Popup", "", "Top", "", "Hud/Safe/Above"], "parents differ")
    require([p for p in nodes if nodes[p]["blocksTouch"]] == ["Hud/Safe/Score", "Hud/Hidden", "Hud/Themed", "Popup/Ok"], "wrong controls take touches")
    require([p for p in nodes if nodes[p]["safeArea"]] == ["Hud/Safe"] and [p for p in nodes if not nodes[p]["visible"]] == ["Hud/Hidden"], "safe area or visibility differs")
    color = lambda path, state="normal": nodes[path]["looks"][state]["textColor"]
    require(color("Loose") == color("Hud/Safe/Above/Name") == [1, 0, 0, 1] and nodes["Hud/Safe/Above/Name"]["text"]["size"] == 48, "the project's theme is not used")
    themed = nodes["Hud/Themed"]
    require(color("Hud/Themed") == [1, 1, 0, 1] and themed["looks"]["normal"]["box"]["color"] == [0, 0, 1, 1] and themed["text"]["padding"][0] == 30, f"a control's own theme differs: {themed}")
    close(themed["looks"]["pressed"], nodes["Popup/Ok"]["looks"]["pressed"], "default style")
    text = nodes["Hud/Safe/Score"]["text"]
    require((text["value"], text["size"], text["lineSpacing"], text["outline"]) == ("1\n2", 30, 6, 6) and text["outlineColor"][3] == 0.5 and color("Hud/Safe/Score") == [0, 1, 0, 1], f"Label Settings differ: {text}")
    left, _, right, _ = nodes["Hud/Wide"]["offsets"]
    require(abs(left + right) < 1.1 and right > 30, f"a label that grows differs: {left}, {right}")
    require(nodes["Hud/Hidden"]["looks"]["normal"]["box"]["color"][3] == 0 and nodes["Hud/Hidden"]["looks"]["normal"]["box"]["border"] == 2, "a frame without a center differs")
    require(all(look["box"] is None for look in nodes["Hud/Bare"]["looks"].values()), "a flat button has a box")

    # One control for every kind of refusal.
    flat = '[sub_resource type="StyleBoxFlat" id="%s"]\n%s\n'
    cases = [
        ("Box", "VBoxContainer", "", "node type VBoxContainer is not supported. Containers cannot arrange their children yet"),
        ("Image", "TextureRect", "", "node type TextureRect is not supported. Images are not supported yet"),
        ("Rich", "RichTextLabel", "", "node type RichTextLabel is not supported"),
        ("Check", "CheckBox", "", "node type CheckBox is not supported"),
        ("Turned", "Control", "rotation = 1.0\nscale = Vector2(2, 2)\nmodulate = Color(1, 1, 1, 0.5)\nz_index = 3", "unsupported settings: modulate, z_index, rotation, scale"),
        ("Clip", "Panel", "clip_contents = true", "unsupported settings: clip_contents"),
        ("Wrap", "Label", "autowrap_mode = 3\nuppercase = true", ["automatic line wrapping is not supported yet", "unsupported settings: uppercase"]),
        ("Fill", "Label", "horizontal_alignment = 3", "the alignment Fill is not supported"),
        ("Shadow", "Label", "theme_override_colors/font_shadow_color = Color(0, 0, 0, 1)", "text shadows are not supported"),
        ("Font", "Label", 'theme_override_fonts/font = SubResource("font")', "fonts are not supported"),
        ("Settings", "Label", 'label_settings = SubResource("settings")', ["text shadows are not supported", "fonts are not supported"]),
        ("Outlines", "Label", 'label_settings = SubResource("outlines")', "its Label Settings use unsupported settings: stacked_outline_count"),
        ("Long", "Label", 'text = "%s"' % ("字" * 4097), "the text is longer than 4096 characters"),
        ("Huge", "Label", "theme_override_font_sizes/font_size = 1001", "font size, outline and line spacing must be at most 1000"),
        ("Far", "Panel", "offset_left = 200000.0\noffset_right = 200010.0", "it is too large or too far away"),
        ("Toggle", "Button", 'toggle_mode = true\nicon = SubResource("icon")', "unsupported settings: toggle_mode, icon"),
        ("Soft", "Panel", 'theme_override_styles/panel = SubResource("soft")', 'the style "panel" uses unsupported settings: skew, expand_margin_left, shadow_size'),
        ("Uneven", "Panel", 'theme_override_styles/panel = SubResource("uneven")', 'the style "panel" must have the same border width on all sides'),
        ("Corner", "Button", 'theme_override_styles/disabled = SubResource("corner")', 'the style "disabled" must have the same border width on all sides and the same radius'),
        ("Skin", "Button", 'theme_override_styles/pressed = SubResource("skin")', 'the style "pressed" is a StyleBoxTexture'),
        ("Layer", "CanvasLayer", "offset = Vector2(5, 0)\nfollow_viewport_enabled = true", "unsupported settings: offset, follow_viewport_enabled"),
        ("Safe", "Label", 'script = ExtResource("safe")', "LiteSafeArea only works on a plain Control, not on a Label"),
        ("Script", "Button", 'script = ExtResource("own")', 'script own.gd is not supported. Use game.ui("Script") in the game code'),
    ]
    refused = '[gd_scene format=3]\n\n[ext_resource type="Script" path="res://addons/wechat_lite/lite_safe_area.gd" id="safe"]\n[ext_resource type="Script" path="res://addons/wechat_lite/lite_interaction.gd" id="tap"]\n'
    refused += '[ext_resource type="Script" path="res://own.gd" id="own"]\n\n[sub_resource type="GradientTexture2D" id="icon"]\n[sub_resource type="SystemFont" id="font"]\n'
    refused += '[sub_resource type="LabelSettings" id="settings"]\nfont = SubResource("font")\nshadow_color = Color(0, 0, 0, 1)\n[sub_resource type="LabelSettings" id="outlines"]\nstacked_outline_count = 1\n'
    refused += flat % ("soft", "skew = Vector2(0.1, 0)\nexpand_margin_left = 4.0\nshadow_size = 4") + flat % ("uneven", "border_width_left = 3") + flat % ("corner", "corner_radius_top_left = 3")
    refused += '[sub_resource type="StyleBoxTexture" id="skin"]\n\n[node name="Main" type="Node3D"]\n\n[node name="Cam" type="Camera3D" parent="."]\n'
    refused += "".join(f'\n[node name="{name}" type="{kind}" parent="."]\n{lines}\n' for name, kind, lines, _ in cases)
    refused += '\n[node name="Mesh" type="MeshInstance3D" parent="Turned"]\n\n[node name="Tap" type="Node" parent="Toggle"]\nscript = ExtResource("tap")\n\n[connection signal="pressed" from="Toggle" to="." method="hide"]\n'
    write(project, {"own.gd": "extends Button\n", "scenes/ui.tscn": refused})
    settings.write_text(stretch)
    expected = [f"- {name}: {reason}" for name, _, _, reasons in cases for reason in ([reasons] if isinstance(reasons, str) else reasons)]
    expected += ["Turned/Mesh: a MeshInstance3D cannot be inside the UI", 'Toggle/Tap: LiteInteraction does not work in the UI. Use game.ui("Toggle").onTap()', 'Toggle: signal connection "pressed" is not supported. Use game.ui("Toggle").onTap()']
    log = run(editor, project, env, "ui: every refusal", ["--export-release", "WeChat Lite M0", str(tmp / "x.zip")], False, expected)
    require(not (tmp / "x.zip").exists() and "SCRIPT ERROR" not in log and "Script: a LiteSafeArea" not in log, f"refusals:\n{log}")
    write(project, {"scenes/ui.tscn": '[gd_scene format=3]\n\n[node name="Main" type="Node3D"]\n\n[node name="Cam" type="Camera3D" parent="."]\n' + "".join(f'\n[node name="C{i}" type="Control" parent="."]\n' for i in range(513))})
    settings.write_text(plain + '\n[gui]\ntheme/custom_font="res://font.tres"\n')
    write(project, {"font.tres": '[gd_resource type="FontFile" format=3]\n\n[resource]\n'})
    run(editor, project, env, "ui: limits of the project", ["--export-release", "WeChat Lite M0", str(tmp / "x.zip")], False, ["The scene has 513 UI nodes; the limit is 512", "GUI > Theme > Custom Font is not supported"])


def write(root, files):
    for name, text in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text(text)


def plugins(root):
    return json.loads((root / "project.config.json").read_text())["setting"].get("useCompilerPlugins")


def code_in(root):
    return {n[5:]: data[0].decode() for n, data in snapshot(root).items() if n.startswith("game/")}


def test_code(editor, demo, tmp):
    """Game code in game/ goes into the exported project, and updates are careful there."""
    project, env = make_project(demo, tmp)
    export, refused = folder_helpers(editor, project, env)
    game = project / "game"

    # A folder that only happens to have this name.
    write(game, {"level.json": "{}", "player.gd": "extends Node\n", "node_modules/x/readme.md": ""})
    out = tmp / "code"
    out.mkdir()
    log = export("folder without code", out / "x.json")
    placeholder = (project / "addons/wechat_lite/template/game/main.js").read_text()
    require(code_in(out) == {"main.js": placeholder} and plugins(out) is None and "level.json" not in log, "a folder without code changed the export")

    # Files as the user writes them, from the first export without code to TypeScript.
    code = {"main.ts": 'import { Score } from "./rules/Score";\nexport default () => { new Score(); };\n// 中文', "rules/Score.ts": "export class Score {}\n", "old.js": "module.exports = 1;\n"}
    write(game, {**code, "types/lite.d.ts": "export {};\n", "tsconfig.json": "{}", ".hidden/x.ts": "", "Notes.md": "", "types/x.d.ts": ""})
    before = snapshot(out)
    log = export("TypeScript", out / "x.json")
    require(code_in(out) == code, f"code differs: {code_in(out)}")
    require(plugins(out) == ["typescript"], "TypeScript is not enabled in an existing project")
    require("game/level.json: not exported" in log and "game/node_modules: not exported" in log and "tsconfig" not in log, f"warnings differ:\n{log}")
    after = snapshot(out)
    require({n for n in before.keys() | after.keys() if before.get(n) != after.get(n)} == {f"game/{n}" for n in [*code, "main.js"]} | {"project.config.json", MARKER}, "unrelated files changed")
    archive = tmp / "code.zip"
    export("ZIP with code", archive)
    with zipfile.ZipFile(archive) as z:
        require({n[5:]: z.read(n).decode() for n in z.namelist() if n.startswith("game/") and not n.endswith("/")} == code, "code in the ZIP differs")
        require(json.loads(z.read("project.config.json"))["setting"]["useCompilerPlugins"] == ["typescript"], "TypeScript is not enabled in the ZIP")

    # Other compiler plugins and the formatting stay; a private file that wins is reported, not changed.
    text = '{"compileType":"game",\t"setting": {"es6": true, "useCompilerPlugins" : ["sass"], "x": {"useCompilerPlugins": false}}, "n": 2.50}'
    (out / "project.config.json").write_text(text)
    private = '{"setting": {"useCompilerPlugins": false}}'
    (out / "project.private.config.json").write_text(private)
    log = export("existing compiler settings", out / "x.json")
    changed = (out / "project.config.json").read_text()
    require(changed == text.replace('["sass"]', '["sass","typescript"]'), f"unexpected edit: {changed}")
    require("project.private.config.json turns off TypeScript" in log and (out / "project.private.config.json").read_text() == private, "private config not handled")
    (out / "project.private.config.json").unlink()
    for config in ['{"compileType":"game"}', '{"compileType":"game","setting":{}}', '{"compileType":"game","setting":{"useCompilerPlugins":false}}']:
        (out / "project.config.json").write_text(config)
        export("compiler settings in " + config, out / "x.json")
        require(plugins(out) == ["typescript"], f"TypeScript not enabled in {config}")
    before = snapshot(out)
    export("unchanged code", out / "x.json")
    require(snapshot(out) == before, "unchanged code rewrote files")

    # Renaming only the case matters: macOS and Windows find the old file under the new name.
    (game / "rules/Score.ts").rename(game / "rules/tmp")
    (game / "rules/tmp").rename(game / "rules/score.ts")
    (game / "old.js").unlink()
    export("renamed and removed code", out / "x.json")
    require(set(code_in(out)) == {"main.ts", "rules/score.ts"} and code_in(out)["rules/score.ts"] == code["rules/Score.ts"], f"code differs: {set(code_in(out))}")

    edited = code["main.ts"] + "\n// edited in DevTools"
    (out / "game/main.ts").write_text(edited)
    refused("code edited in the exported project", out, ["were edited, or a previous export was interrupted: game/main.ts", "Edit game code in the game folder of the Godot project"])
    (out / "game/main.ts").write_text(code["main.ts"])
    write(out, {"game/extra.ts": "// mine"})
    write(game, {"extra.ts": "// new"})
    refused("file of the user in the way", out, "are not from this exporter and would be overwritten: game/extra.ts")
    (out / "game/extra.ts").unlink()
    (out / "game/rules").rename(tmp / "moved")
    (out / "game/rules").symlink_to(tmp / "moved")
    write(game, {"rules/deep/x.ts": ""})
    refused("linked folder in the output", out, "contains a symbolic link: game/rules")


def test_code_checks(editor, demo, tmp, artifact=None):
    """Code that cannot work is refused, and the first files of a project are created with care."""
    project, env = make_project(demo, tmp)
    export, refused = folder_helpers(editor, project, env)
    game = project / "game"

    # Everything wrong with the code is reported at once, together with the scene.
    write(game, {"start.ts": "", "score.ts": "", "score.js": "", "分数.ts": "", "my file.js": "", "Upper.TS": ""})
    (game / "linked.ts").symlink_to(project / "project.godot")
    (game / "folder").symlink_to(project / "scenes")
    robot = project / "scenes/robot.tscn"
    scene = robot.read_text()
    robot.write_text(scene + '\n[node name="Panel" type="Sprite2D" parent="."]\n')
    empty = tmp / "empty"
    empty.mkdir()
    refused("every problem at once", empty, ["Panel: node type Sprite2D", "game: there is code, but no main.ts or main.js", "game/score.ts: there is also a score.js",
            "game/分数.ts: use only letters", "game/my file.js: use only letters", "game/linked.ts: symbolic links", "game/folder: symbolic links"])
    robot.write_text(scene)
    shutil.rmtree(game)
    write(game, {"main.js": "export default () => {};\n", "Upper.TS": ""})
    js = tmp / "js"
    js.mkdir()
    log = export("JavaScript", js / "x.json")
    require(set(code_in(js)) == {"main.js"} and plugins(js) is None and "game/Upper.TS: not exported" in log, "JavaScript export differs")
    write(game, {"big.js": "//" + "x" * (4 << 20)})
    refused("code counts towards the size", js, "Package > Max Size allows 4.00 MiB")

    # The menu item adds only what is missing.
    create = ["--script", str(project / "tests/fixtures/create_code.gd")]
    starter = project / "addons/wechat_lite/game_template"
    names = ["main.ts", "tsconfig.json", "types/lite.d.ts"]
    shutil.rmtree(game)
    run(editor, project, env, "code: menu creates the first files", create, True)
    require({n: d[0] for n, d in snapshot(game).items()} == {n: (starter / n).read_bytes() for n in names}, "first files differ")
    first_line = (starter / names[2]).read_text().split("\n")[0]
    write(game, {"main.ts": "// mine", "tsconfig.json": "{}", names[2]: first_line + "\n// from an older version"})
    run(editor, project, env, "code: menu updates only the types", create, True)
    require((game / "main.ts").read_text() == "// mine" and (game / "tsconfig.json").read_text() == "{}" and (game / names[2]).read_bytes() == (starter / names[2]).read_bytes(), "wrong files replaced")
    write(game, {names[2]: "// mine"})
    (game / "main.ts").rename(game / "main.js")
    run(editor, project, env, "code: menu keeps the user's files", create, True)
    require((game / names[2]).read_text() == "// mine" and not (game / "main.ts").exists(), "the user's files were replaced")

    # What a new project starts with: the same scene, and the code embedded by threejs_template_builder.py.
    shutil.rmtree(game)
    write(game, {"main.ts": (demo.parents[0] / "new_main.ts").read_text()})
    new = tmp / "new"
    new.mkdir()
    export("code of a new project", new / "x.json")
    if artifact:
        shutil.copytree(new, artifact)


def test_example(editor, example, tmp, artifact=None):
    """The complete game in examples/ exports without any complaint."""
    project, env = make_project(example, tmp)
    run(editor, project, env, "example: import", ["--editor", "--import"], True)
    out = tmp / "example"
    out.mkdir()
    log = run(editor, project, env, "example: export", ["--export-release", "WeChat Mini Game", str(out / "x.json")], True)
    require("WARNING: WeChat Lite" not in log, f"the example exports with warnings:\n{log}")
    for name in ["main.ts", "rules.ts"]:
        require((out / "game" / name).read_bytes() == (example / "game" / name).read_bytes(), f"{name} differs")
    scene = json.loads((out / "scene.json").read_text())
    require({c["source"] for c in scene["clips"]} == {"Walk", "Hit", "Win", "Lose", "Pulse"}, "animations of the example differ")
    if artifact:
        shutil.copytree(out, artifact)


def test_content(editor, demo, tmp, artifact=None):
    """Content package, re-export and plugin switching."""
    project, env = make_project(demo, tmp)
    fixture = project / "scenes" / "robot.tscn"
    original = fixture.read_text()
    full = tmp / "fixture.zip"

    def export(label, path, success, expected=None):
        run(editor, project, env, label, ["--export-release", "WeChat Lite M0", str(path)], success, expected)
        require(path.exists() == success, f"{label}: wrong artifact state")

    export("original preset export", full, True)
    orig_hash, glb_bytes = inspect_zip(full)
    print(f"PASS GLB/manifest: {glb_bytes} bytes, SHA-256 {orig_hash}", flush=True)

    fixture.write_text(original.replace('metadata/extras = {"lite_id": "robot"}',
                                        'position = Vector3(0.15, 0, 0)\nmetadata/extras = {"lite_id": "robot"}'))
    changed = tmp / "changed.zip"
    export("transform re-export", changed, True)
    changed_hash, _ = inspect_zip(changed, 0.15)
    require(changed_hash != orig_hash, "changed transform did not change GLB hash")
    print("PASS transform + manifest changed", flush=True)
    fixture.write_text(original)

    previous = full.read_bytes()
    run(editor, project, env, "existing ZIP refused", ["--export-release", "WeChat Lite M0", str(full)], False, "Output ZIP already exists")
    require(full.read_bytes() == previous, "existing ZIP changed")

    project_cfg = project / "project.godot"
    cfg = project_cfg.read_text()
    disabled = cfg.replace('enabled=PackedStringArray("res://addons/wechat_lite/plugin.cfg")', "enabled=PackedStringArray()")
    require(disabled != cfg, "unable to disable plugin")
    project_cfg.write_text(disabled)
    export("disabled platform cannot export", tmp / "disabled.zip", False)
    project_cfg.write_text(cfg)
    restored = tmp / "restored.zip"
    export("re-enabled platform / preset recovered", restored, True)
    inspect_zip(restored)

    if artifact:
        with artifact.expanduser().open("xb") as output:
            output.write(full.read_bytes())
        print(f"Content fixture copied to {artifact}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--godot", type=Path, required=True)
    parser.add_argument("--artifact", type=Path, help="Optional copy of the ZIP to nonexistent output file")
    parser.add_argument("--project-artifact", type=Path, help="Optional copy of the project folder to nonexistent path")
    parser.add_argument("--showcase-artifact", type=Path, help="Optional copy of the showcase project, for runtime/scripts/test-real.mjs")
    parser.add_argument("--code-artifact", type=Path, help="Optional copy of the project of a new Three.js project, with its game code")
    parser.add_argument("--example-artifact", type=Path, help="Optional copy of the exported example, for the smoke check with --game test/example-check")
    parser.add_argument("--ui-artifact", type=Path, help="Optional copy of the exported UI scene, for the smoke check with --game test/ui-check")
    parser.add_argument("--only", help="Run only the group with this name, e.g. editor")
    args = parser.parse_args()
    editor = args.godot.resolve()
    require(editor.is_file(), "editor not found")
    print("Editor:", subprocess.check_output([str(editor), "--version"], text=True).strip(), flush=True)
    demo = Path(__file__).resolve().parents[1]
    with tempfile.TemporaryDirectory(prefix="godot-threejs-m0-test-") as tmp:
        tmp = Path(tmp)
        clean = tmp / "clean"
        shutil.copytree(demo, clean, ignore=shutil.ignore_patterns(".godot"))
        base, env = make_project(clean, tmp / "base")
        shutil.copy(demo.parent / "project_template/game/main.ts", tmp / "base/new_main.ts")
        shutil.copy(demo.parent / "runtime/test/ui-godot.json", tmp / "base/ui-godot.json")
        run(editor, base, env, "fresh import / plugin", ["--editor", "--import"], True)
        # Each group edits its own copy of the imported project, so they can run side by side.
        with ThreadPoolExecutor(max_workers=6) as pool:
            groups = {
                "content": (test_content, args.artifact),
                "scene_refusals": (test_scene_refusals,),
                "every_refusal": (test_every_refusal,),
                "folder": (test_folder, args.project_artifact and args.project_artifact.expanduser()),
                "folder_refusals": (test_folder_refusals,),
                "settings": (test_settings,),
                "editor": (test_editor,),
                "hidden": (test_hidden,),
                "ui": (test_ui, args.ui_artifact and args.ui_artifact.expanduser()),
                "code": (test_code,),
                "code_checks": (test_code_checks, args.code_artifact and args.code_artifact.expanduser()),
                "example": (test_example, args.example_artifact and args.example_artifact.expanduser()),
                "showcase": (test_showcase, args.showcase_artifact and args.showcase_artifact.expanduser()),
            }
            require(not args.only or args.only in groups, f"--only must be one of {', '.join(groups)}")
            jobs = [pool.submit(test, editor, demo.parent / "examples/catch-the-robot" if name == "example" else base, tmp / name, *extra) for name, (test, *extra) in groups.items() if args.only in (None, name)]
        for job in jobs:
            job.result()
    print("PASS all Godot integration checks", flush=True)


if __name__ == "__main__":
    main()
