# Godot → Three.js / WeChat Lite（M1a）

此 demo 验证 Godot EditorExportPlatform 插件可独立于完整 Web/WASM/PCK 模式直接输出可导入微信开发者工具的小游戏工程。导出时不需要 Node。不修改引擎的运行时、渲染、现有 Web exporter 或模板；编辑器只加了下面的新建项目选项。

## 新建项目

用本分支编译的编辑器，在「新建项目」窗口选 **Three.js**。新项目已启用导出插件，带导出预设 WeChat Mini Game、可点击的示例场景 `main.tscn` 和游戏代码 `game/main.ts`，打开后可直接导出。导出目录要选在项目文件夹之外。

- Three.js 不是 Godot 的渲染器：编辑器里用兼容渲染器预览，导出后由 Three.js 运行。
- 项目文件在编译时打包进编辑器，来自 `demo/addons/wechat_lite`、`demo/scenes/robot.tscn` 和 `project_template/`；`game/` 里的 `tsconfig.json` 和 `types/lite.d.ts` 来自插件的 `game_template/`。改了这些文件后，要重新编译编辑器，新项目才会用上；已有项目不会自动更新。
- 目标文件夹里已有同名文件时会拒绝创建，不覆盖。

## 使用

验收编辑器：`4.9.dev.custom_build.1d0a6fe97`（项目基线 `1d0a6fe97e`）。其他版本未验证；需使用含 glTF、ZIP 的 editor build。

```sh
cd /Volumes/space/godot-threejs-m0/integrations/threejs-minigame/demo
python3 tests/test_export.py --godot /Volumes/space/godot/bin/godot.macos.editor.arm64
```

测试只在临时目录的工程副本中运行，分 13 组并行（约 55 秒）：内容与重复导出、场景反例、每类不支持内容的反例、目录导出与安全更新、输出位置反例、预设字段、编辑器操作（导出面板、预设丢失与恢复、Web 资源包）、含骨骼模型的 showcase 场景、隐藏节点、界面、游戏代码的导出与更新、游戏代码的反例和初始文件、完整示例。`--only 组名` 只跑一组，如 `--only editor`。`--artifact 新文件.zip` 保存导出的 ZIP，`--project-artifact 新目录` 保存机器人工程，`--showcase-artifact 新目录` 保存 showcase 工程和 Godot 参考姿势（供 `runtime/scripts/test-real.mjs` 对照），`--code-artifact 新目录` 保存带新建项目代码的工程，`--example-artifact 新目录` 保存完整示例的工程，`--ui-artifact 新目录` 保存界面场景的工程（供 `runtime` 的 `test/ui-check` 使用）。

## 导出

在编辑器中：启用插件，项目 → 导出 → WeChat Lite M0 → 导出项目，然后选一种：

- **`.json`：导出工程目录（日常用这个）。** 进入一个空目录直接保存。文件名不重要，插件只使用所在目录，不会生成你输入的那个文件。
- **`.zip`：同样内容的压缩包**，用于归档和 CI。已存在的 ZIP 不会被覆盖。

命令行：

```sh
GODOT=/Volumes/space/godot/bin/godot.macos.editor.arm64
WORK=$(mktemp -d)
cp -R . "$WORK/project"
mkdir "$WORK/wechat"
"$GODOT" --headless --path "$WORK/project" --editor --import
"$GODOT" --headless --path "$WORK/project" --export-release "WeChat Lite M0" "$WORK/wechat/project.config.json"
```

然后在微信开发者工具「小游戏」页导入该目录。相对路径以 Godot 工程目录为准；输出必须在工程目录之外。不要使用标准的导出 PCK/ZIP 或补丁按钮（本目标明确拒绝）。导出的是已保存的入口场景，与当前正在编辑的场景无关。

### 预设字段

| 字段 | 留空或默认 | 说明 |
| --- | --- | --- |
| Scene > Entry | 工程的主场景 | 已保存的 `.tscn` |
| Project > Name | 首次导出用 Godot 工程名，之后不改 | 单行，最多 64 个字符 |
| Project > App ID | 首次导出用开发者工具的小游戏游客号，之后不改 | `wx` 加 16 位小写十六进制 |
| Project > Orientation | Portrait（竖屏） | 每次导出都写入 `game.json` |
| Package > Max Size | 4 MiB | 整个工程超过就拒绝导出；最大可设 20 MiB。微信不分包的上限是 4 MiB，调高后仍会警告 |

填错时，导出面板会显示原因并禁用「导出项目」；命令行一次列出全部错误，退出码非零。

预设保存在 `export_presets.cfg`，请提交到 Git：停用插件后保存预设，会丢失本平台的预设。丢失后先启用插件，再从 Git 恢复该文件并重开工程。

### 再次导出到同一目录

- 只替换内容有变化的文件，开发者工具会自动刷新。
- `.wechat-lite.json` 记录插件写出的文件。没有它的非空目录会被拒绝。
- `project.config.json` 只在首次导出时生成，因为开发者工具会改写它。之后只更新预设里填写了的项目名和 AppID，其他内容和格式不动。想恢复默认就删掉它再导出。
- `project.private.config.json` 和其他文件从不改动。它的优先级高于 `project.config.json`，如果其中的项目名或 AppID 与预设不同，导出时会警告。
- 插件写出的文件如果被手工改过，导出会停止并列出文件名。删掉这些文件再导出即可恢复。
- 中途失败会恢复上一次的结果。如果进程被强制结束，下次导出可能提示文件被改过，同样删掉列出的文件再导出。

## 工程内容

```
wechat/
├── game.js / game.json / THREE-LICENSE.txt   # 来自 addons/wechat_lite/template
├── project.config.json                       # 首次生成
├── game/               # 游戏代码；项目里没有时，只有一个空的 main.js
├── scene.json          # schemaVersion=4 / runtimeVersion=0.4.0
├── assets/main.glb     # 整个场景
├── manifest.json       # scene+GLB bytes / SHA-256，不含自身
└── .wechat-lite.json   # 导出清单，用于安全更新
```

- 模型超过 8 MiB 会拒绝；整个工程的上限见预设字段。
- `template/` 是预构建的 runtime，由 `runtime/` 中的 `npm run pack-template` 生成并提交到 Git。不要手工修改；改了 runtime 源码后必须重新生成，`npm test` 会检查是否一致。

## 游戏代码

游戏逻辑用 TypeScript 或 JavaScript 写，放在 Godot 项目的 `game/` 文件夹，入口是 `main.ts` 或 `main.js` 默认导出的函数。能用的接口都在 `game/types/lite.d.ts`，VS Code 会据此补全和检查。完整的小游戏见 [`examples/`](../examples/README.md)。

- 打开：菜单「项目 → 工具 → Open Game Code Folder」。Godot 的文件面板不显示 `.ts`。已有的项目第一次点它时，会创建入口文件；以后只更新由插件生成的 `types/lite.d.ts`，不动你写的文件。
- 试玩：导出后在微信开发者工具里看效果。在 Godot 里点「运行」不会执行这些代码。
- 改代码：在 Godot 项目里改，然后重新导出。直接改微信工程里的代码，下次导出会停下来提示，不会覆盖。
- 导出时原样复制 `.ts` 和 `.js`，由开发者工具编译；有 `.ts` 时，自动在 `project.config.json` 里开启 TypeScript 编译。类型写错**不会**拦下导出或运行，要看 VS Code 的提示。
- 不导出：`.d.ts`、以 `.` 开头的文件和其他类型的文件。`.json` 和 `node_modules` 会给出警告，因为代码加载不了它们。
- 拒绝导出：缺少入口文件、同名的 `.ts` 和 `.js`、文件名或文件夹名含有字母、数字、`_`、`-`、`.` 以外的字符、符号链接。

## 点击播放动画

1. 在要点击的节点下添加子节点 `LiteInteraction`。父节点就是点击目标，须是 Node3D 或 MeshInstance3D，自身或子节点里有网格。
2. 在 Inspector 的 Clip 填动画名，如 `Nod`；动画库里的写 `库名/动画名`。
3. 只有多个 AnimationPlayer 有同名动画、又无法判断是哪个时，才需要设置 Player。目标节点内部的播放器优先。

每个目标一个点击。以手指按下时点中的为准，松开时触发，所以移动中的物体也能点中。前面的物体会挡住后面的。同一个 AnimationPlayer 一次只播一个动画；播完停在最后一帧；设为自动播放的动画会在开始时播放。

## 文字和按钮

在 3D 场景里加一个 `CanvasLayer`，下面放 `Label`、`Button`、`Panel`、`ColorRect` 或 `Control`，导出后由 runtime 画在 3D 画面前面。代码用 `game.ui("UI/Score")` 找到它们，可以改文字、显示隐藏、禁用和响应点击。

1. **项目设置：** Display > Window > Stretch 的 Mode 设为 `canvas_items`，Aspect 设为 `expand`。不设也能导出，但 Godot 里看到的位置和小游戏不同，会给出警告。
2. **避开刘海和右上角的胶囊按钮：** 添加节点 `LiteSafeArea`，把控件放在它下面。它在 Godot 里总是铺满父节点，到手机上才让开。全屏的底板不要放进去。
3. **位置：** 用锚点和偏移摆放。文字比控件大时，Godot 会撑大控件，导出的是撑大后的大小；运行中改成更长的文字不会再撑大，而是横向压缩，所以要留出余量。
4. **触摸：** 按钮、`Panel` 和 `ColorRect` 会挡住后面的 3D 场景，`Label` 不挡，都可以用 Mouse Filter 改：`Stop` 挡，`Pass` 和 `Ignore` 不挡（按钮只有设为 `Ignore` 才不挡，这时也点不了）。普通 `Control` 从不挡，这一点和 Godot 不同，因为它通常只是铺满屏幕的父节点。

样式可以写在控件上，也可以来自 Label Settings、控件的主题或项目主题。文字用手机自带的字体，英文和数字的字形会和 Godot 不同。

## 支持范围

场景有问题时会一次列出全部问题和节点路径，不输出文件。场景引用的文件不存在时，先单独列出缺失的文件。

| 类别 | 支持 | 拒绝 |
| --- | --- | --- |
| 节点 | Node3D、MeshInstance3D、Skeleton3D、BoneAttachment3D、相机、三种灯、AnimationPlayer、WorldEnvironment；嵌套场景和导入的 GLB；节点名不限 | 其他类型、LiteInteraction 和 LiteSafeArea 以外的脚本、信号连接 |
| 材质 | 无贴图的 StandardMaterial3D：颜色、金属度、粗糙度、自发光、透明、双面、无光照、顶点色 | **贴图**、ShaderMaterial、其他材质效果 |
| 网格 | 基础网格、导入的网格、骨骼蒙皮（每顶点 4 个权重） | 形变（blend shape）、8 个权重 |
| 动画 | 位移、旋转、缩放；不循环、循环、往返；自动播放 | 方法调用等其他轨道、压缩轨道、Speed Scale、Next |
| 相机和灯 | 一个透视相机（多个时只能有一个开启 Current）；方向光、点光源、聚光灯 | 正交相机、阴影、投影贴图 |
| 界面 | CanvasLayer、Control、Label、Button、Panel、ColorRect；字号、颜色、描边、对齐、手动换行；StyleBoxFlat 的底色和统一的圆角、边框；按钮的普通、按下、禁用样式；最多 512 个 | 自动排列的容器、图片和图标、自定义字体、自动换行、阴影、旋转和缩放、透明度（Modulate）、其他控件 |
| 环境 | 背景：默认清屏色或纯色；环境光：纯色 | 天空背景、天空环境光 |

会给出警告但仍导出：

- 界面：拉伸模式不对、窗口的横竖和导出方向不一致、按钮各状态的内容边距不同（文字固定在普通状态的位置）、项目里有翻译（按场景里的原文导出）。
- 隐藏的节点会导出，开始时不显示，由游戏代码决定何时显示；项目里有游戏代码时不再警告。它们计入包体，里面有不支持的内容时同样拒绝导出；不需要的请从场景里删除。隐藏的相机不会被选用。
- 没有 WorldEnvironment 时没有环境光，背光面是黑的，与 Godot 运行时一致（编辑器视口有预览光，看起来会更亮）。
- 辉光、雾、色调映射等环境效果被忽略。
- 点光源和聚光灯固定按平方反比衰减。把 Godot 中的 Attenuation 设为 2，两边效果才一致。
- 同一网格的多个实例会各存一份，重复较多时提示大小。

画面按项目所选渲染器换算，已与 Compatibility 渲染器做过截图对照，接近但不保证像素一致。需要固定的节点标识时，可在节点元数据 `extras` 中写 `{"lite_id": "名称"}`，否则按节点路径自动生成。

检查只针对兼容性，不是安全沙箱，只导出你信任的工程。CLI 测试不等于真机验证、性能结论、过审或标准 Web 模板回归。
