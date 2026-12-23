# Godot → Three.js / WeChat Lite (M0)

此 demo 验证 Godot EditorExportPlatform 插件可独立于完整 Web/WASM/PCK 模式输出轻量场景包。不修改引擎内核、现有 Web exporter 或模板。

## 使用

验收编辑器：`4.9.dev.custom_build.1d0a6fe97`（项目基线 `1d0a6fe97e`）。其他版本未验证；需使用含 glTF、ZIP 的 editor build。

```sh
cd /Volumes/space/godot-threejs-m0/integrations/threejs-minigame/demo
python3 tests/test_export.py --godot /Volumes/space/godot/bin/godot.macos.editor.arm64
```

测试脚本只在临时目录复制工程、导入、进行真实预设导出、修改局部变换、拒绝多个负例并停用再启用插件。验证 GLB 相机/光源/动画、manifest 哈希与失败不产生输出。可加 `--artifact /tmp/new-content.zip` 保存通过的内容 ZIP（文件必须不存在）。

手动运行：

```sh
GODOT=/Volumes/space/godot/bin/godot.macos.editor.arm64
WORK=$(mktemp -d)
cp -R . "$WORK/project"
"$GODOT" --headless --path "$WORK/project" --editor --import
"$GODOT" --headless --path "$WORK/project" --export-release "WeChat Lite M0" "$WORK/content.zip"
unzip -l "$WORK/content.zip"
```

在 editor 打开临时副本 `project.godot`，启用项目插件 `WeChat Lite M0`，项目 → 导出 → WeChat Lite M0 → 导出项目，输出新的 ZIP。不要使用标准导出 PCK/ZIP 或补丁按钮（本目标明确拒绝）。选择已保存的入口场景，不依赖当前正在编辑的场景。

## 内容包

```
content.zip
├── scene.json         # schemaVersion=1 / runtimeVersion=0.1.0
├── assets/robot.glb    # Robot、Cam、KHR_lights_punctual KeyLight、Nod
└── manifest.json      # scene+GLB bytes / SHA-256，不含自身
```

- `targetNode` 从生成的 GLB `extras.lite_id=robot` 回读实际唯一节点名。JSON 只引用相机，声明独立 ambientLight、非循环 Nod 和 tap→playClip；不会重复 GLB 的方向光。
- ZIP 暂存于输出同目录，回读逐文件确认后改名。拒绝已有输出、无效或超过 1 MiB 解压资源的内容；1 MiB 是本测试预算，不是微信平台限额。
- 内容 ZIP 不含完整 Three.js 运行时或 WASM/PCK；结合 runtime 轨道生成微信开发者工具工程。

## 支持范围

仅支持可信的无贴图 M0 fixture：Node3D、MeshInstance3D（BoxMesh / StandardMaterial3D）、一个 Camera3D、一个 DirectionalLight3D、一个 AnimationPlayer（Nod 线性 rotation_3d tracks）。节点、内嵌资源属性有白名单。未知节点/属性/资源、外部资源、脚本、嵌套/继承场景、信号、Call Method 动画轨、缺失 Nod 和重复 ID 明确报错。不自动翻译 GDScript，不宣称是任意 Godot 项目的安全沙箱。已保存入口先预检后离线实例化，不加入 SceneTree。

CLI 验收不等于微信真机验证、纹理适配、性能结论、过审或标准 Web 模板回归。
