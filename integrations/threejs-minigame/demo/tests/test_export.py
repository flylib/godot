#!/usr/bin/env python3
"""Run the real custom Export Platform in an isolated demo copy."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import tempfile
import zipfile

EXPECTED = {
    "schemaVersion": 1, "runtimeVersion": "0.1.0", "entryScene": "robot",
    "models": [{"id": "robot", "file": "assets/robot.glb", "targetNode": "Robot"}],
    "camera": {"model": "robot", "node": "Cam"},
    "ambientLight": {"color": [1, 1, 1], "intensity": 0.7},
    "clips": [{"id": "nod", "model": "robot", "name": "Nod", "loop": "none"}],
    "interactions": [{"event": "tap", "target": "robot", "action": {"type": "playClip", "clip": "nod"}}],
}


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def inspect_zip(path, robot_x=0.0):
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        require(len(names) == len(set(names)), "duplicate ZIP entry")
        require(set(names) - {"assets/"} == {"scene.json", "manifest.json", "assets/robot.glb"}, "unexpected ZIP entries")
        scene = json.loads(z.read("scene.json"))
        require(scene == EXPECTED, "scene contract differs or duplicates glTF light")
        manifest = json.loads(z.read("manifest.json"))
        require(manifest["schemaVersion"] == 1 and len(manifest["files"]) == 2, "invalid manifest")
        require({e["path"] for e in manifest["files"]} == {"scene.json", "assets/robot.glb"}, "manifest coverage")
        for e in manifest["files"]:
            b = z.read(e["path"])
            require(e["bytes"] == len(b) and e["sha256"] == hashlib.sha256(b).hexdigest(), "manifest verification failed")
        glb = z.read("assets/robot.glb")
    magic, version, length, json_size, chunk = struct.unpack_from("<5I", glb)
    require(magic == 0x46546C67 and version == 2 and length == len(glb) and chunk == 0x4E4F534A, "bad GLB header")
    doc = json.loads(glb[20:20 + json_size])
    require(not doc.get("images") and not doc.get("textures"), "unexpected textures")
    nodes = doc["nodes"]
    robot = [n for n in nodes if n.get("extras", {}).get("lite_id") == "robot"]
    require(len(robot) == 1 and robot[0]["name"] == scene["models"][0]["targetNode"], "robot extras/name lost")
    require(abs(robot[0].get("translation", [0.0])[0] - robot_x) < 1e-5, "transform re-export failed")
    require(sum(n.get("name") == robot[0]["name"] for n in nodes) == 1, "ambiguous target name")
    cameras = [n for n in nodes if "camera" in n]
    require(len(cameras) == 1 and cameras[0]["name"] == scene["camera"]["node"], "GLB camera mismatch")
    require(doc["cameras"][cameras[0]["camera"]]["type"] == "perspective", "bad camera")
    lights = doc["extensions"]["KHR_lights_punctual"]["lights"]
    require(len(lights) == 1 and lights[0]["type"] == "directional", "directional KHR light missing")
    light_nodes = [n for n in nodes if "KHR_lights_punctual" in n.get("extensions", {})]
    require(len(light_nodes) == 1 and light_nodes[0]["extensions"]["KHR_lights_punctual"]["light"] == 0, "light node mismatch")
    require(len(doc["animations"]) == 1 and doc["animations"][0]["name"] == scene["clips"][0]["name"], "Nod missing")
    animation = doc["animations"][0]
    require(len(animation["channels"]) == 1, "M0 requires one channel")
    channel = animation["channels"][0]
    require(channel["target"]["path"] == "rotation" and nodes[channel["target"]["node"]]["name"] == "Head", "rotation channel lost")
    output = doc["accessors"][animation["samplers"][channel["sampler"]]["output"]]
    require(output["count"] == 3 and output["max"][0] > 0.2, "Nod rotation keys missing")
    return hashlib.sha256(glb).hexdigest(), len(glb)


def run(editor, project, env, label, arguments, success, expected=None):
    p = subprocess.run([str(editor), "--headless", "--path", str(project), *arguments],
                       env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=120)
    if success:
        require(p.returncode == 0 and "SCRIPT ERROR" not in p.stdout and "ERROR:" not in p.stdout,
                f"{label} failed ({p.returncode}):\n{p.stdout}")
    else:
        require(p.returncode != 0, f"{label} unexpectedly succeeded:\n{p.stdout}")
        if expected:
            require(expected in p.stdout, f"{label} failed for wrong reason:\n{p.stdout}")
    print(f"PASS {label}: exit {p.returncode}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--godot", type=Path, required=True)
    parser.add_argument("--artifact", type=Path, help="Optional copy to nonexistent output file")
    args = parser.parse_args()
    editor = args.godot.resolve()
    require(editor.is_file(), "editor not found")
    print("Editor:", subprocess.check_output([str(editor), "--version"], text=True).strip(), flush=True)
    demo = Path(__file__).resolve().parents[1]
    with tempfile.TemporaryDirectory(prefix="godot-threejs-m0-test-") as tmp:
        tmp = Path(tmp)
        project, home = tmp / "project", tmp / "home"
        home.mkdir()
        shutil.copytree(demo, project, ignore=shutil.ignore_patterns(".godot", "*.uid", "*.import", "*.zip", "*.log", "__pycache__"))
        env = dict(os.environ, HOME=str(home))
        run(editor, project, env, "fresh import / plugin", ["--editor", "--import"], True)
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

        method = original.replace('tracks/0/type = "rotation_3d"', 'tracks/0/type = "method"')
        method = re.sub(r"tracks/0/keys = [^\n]+", 'tracks/0/keys = {"times": PackedFloat32Array(0.1, 0.3), "transitions": PackedFloat32Array(1, 1), "values": [{"args": [], "method": &"hide"}, {"args": [], "method": &"show"}]}', method)
        negatives = [
            ("unsupported node", original + '\n[node name="Forbidden" type="Control" parent="."]\n', "Unsupported node"),
            ("Call Method track", method, "Call Method track is unsupported"),
            ("missing required clip", original.replace('"Nod"', '"Wave"'), "Missing required clip Nod"),
            ("duplicate target id", original.replace('position = Vector3(0, 1.16, 0)', 'position = Vector3(0, 1.16, 0)\nmetadata/extras = {"lite_id": "robot"}'), "Exactly one Node3D may have extras"),
            ("unsupported material property", original.replace("roughness = 0.7", "roughness = 0.7\nmetallic_specular = 0.8"), "Unsupported M0 StandardMaterial3D property"),
            ("script attachment", original.replace("[sub_resource", '[ext_resource type="Script" path="res://scenes/negative.gd" id="1"]\n\n[sub_resource', 1).replace('metadata/extras = {"lite_id": "robot"}', 'script = ExtResource("1")\nmetadata/extras = {"lite_id": "robot"}'), "M0 prohibits external resources"),
        ]
        (fixture.parent / "negative.gd").write_text("extends Node3D\n")
        for i, (label, content, reason) in enumerate(negatives):
            fixture.write_text(content)
            export(label, tmp / f"negative-{i}.zip", False, reason)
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

        if args.artifact:
            with args.artifact.expanduser().open("xb") as output:
                output.write(full.read_bytes())
            print(f"Content fixture copied to {args.artifact}", flush=True)
    print("PASS all Godot M0 integration checks", flush=True)


if __name__ == "__main__":
    main()
