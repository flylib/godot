# Godot Lite · 微信小游戏 Three.js runtime

> 当前为 0.4.0（场景 JSON v4，与插件一起发布，不读旧版本；旧工程重新导出即可）。下文标有 M0 或日期的小节是历史记录，其中的 schemaVersion=1、`robot.glb`、哈希和大小不再适用。

本目录是原生微信小游戏输出的独立 TypeScript 运行时。Godot 编辑器插件在相邻的 ../demo 中呈现和导出 3D 内容；运行时不修改 Godot 内核或完整 Web/WASM/PCK 导出流程。轻量包不含 Godot WASM/PCK、网络请求、登录、下载执行 JS、第三方服务或贴图/压缩解码器。

## 游戏接口

场景加载后，runtime 调用工程里 `game/main.js` 默认导出的函数，并传入 `game`。接口和说明都在 `src/game-api.ts`，设计见 `../docs/game-logic-plan.md`。

- `src/game.ts` 实现接口，`src/animation.ts` 播放动画，`src/model.ts` 加载场景。
- `npm run pack-template` 同时用 `src/game-api.ts` 生成插件里的 `game_template/types/lite.d.ts`。改了接口后要重新生成，`npm test` 会检查。
- 游戏代码抛出的错误会停止运行并弹窗「游戏代码出错」。控制台里的错误对象带有 `game/` 中的文件和行号，TypeScript 也能对应到源码行。
- `npm run smoke -- 工程目录 --game 代码目录` 用指定的代码代替工程里的 `game/`，在 Chromium 中运行。`test/game-check` 是配合机器人工程的例子，`test/example-check` 会自动玩 `examples/catch-the-robot` 导出的工程：赢一局，再输一局。
- 冒烟测试加 `--size 390x844` 可指定屏幕大小。`test/ui-check` 用真实触摸检查界面，配合下面的工程使用：先 `node test/fixture.mjs --write 新目录 test/ui-godot.json`，再 `npm run build -- --fixture 新目录 --name 名称`，最后 `npm run smoke -- dist/名称 --game test/ui-check`。
- `test/ui-godot.json` 是 Godot 算出的控件位置，由 `test/ui-godot.gd` 生成，用来核对 `src/ui.ts` 的布局。

## 构建

使用 Node.js 18+（本次为 24.15.0）、npm 和已安装的锁定依赖。Three.js 和 GLTFLoader 都来自 **three@0.188.0**，构建器 esbuild@0.27.3；package-lock.json 中记录官方 npm registry 和 SHA-512 完整性。不要执行依赖安装脚本。

```sh
npm ci --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org
npm test
npm run build:primitive
npm run build:texture
```

### 随插件分发的 runtime

`npm run pack-template` 把 runtime 预构建到 `../demo/addons/wechat_lite/template/`，Godot 导出时直接使用，不需要 Node。修改 `src/` 或 `template/` 后必须重新运行并提交结果；`npm test` 会重新构建并比对，不一致就失败。

检查 Godot 直接导出的工程目录（参数是路径，不是 dist 名称）：

```sh
npm run smoke -- /绝对路径/wechat
node scripts/test-real.mjs /绝对路径/wechat
```

`smoke` 加 `--image 文件.png` 可保存场景第一帧，用来和 Godot 画面对照。`test-real.mjs` 检查相机、灯光和每个点击目标；旁边有 `<目录>.poses.json`（由 demo 测试的 `--showcase-artifact` 生成）时，还会逐点对照 Godot 中的动画位置。

### 手动组装（primitive / texture 真机测试包，以及对照用）

请从相邻 demo 的真实 Godot 导出预设获取 content.zip，只解压自己生成的可信 ZIP 到新的目录。以下路径为例：

```sh
mkdir -p dist/content
unzip /tmp/content.zip -d dist/content
npm run build -- --fixture dist/content --name robot
node scripts/test-real.mjs dist/content
npm run smoke -- robot
```

M0 记录：Godot 加灯光版是当时的最终 fixture：schemaVersion=1，runtimeVersion=0.1.0，唯一 Robot/Cam/KeyLight 和非循环 Nod，tap → playClip。manifest.json 包含 scene.json 和 assets/robot.glb 的 SHA-256 / 解压字节数。构建根据 manifest 一一读取并校验长度/哈希、拒绝目录穿越/外部 URI、检查 GLB 2.0 和指定节点/动画。运行时校验版本、数据字段和长度，仅加载包内静态文件，不将这项构建期 SHA 检查冒充真机签名校验。

构建生成独立 dist/<name>/game.js（IIFE）、game.json、project.config.json、THREE-LICENSE.txt 与必要资源；dist/<name>.build-info.json 保存每文件字节数、SHA-256。输出目录已存在就拒绝；再次导出用新的 --name，防止覆盖用户已经导入的工程。node_modules 和 dist 不提交。

## 真机/DevTools 操作

开发者工具打开「小游戏」→ 导入项目 → 选择新构建目录，确认 compileType=game。模板 AppID=wx6ac3f5090a6b99c5 是开发者工具内置的**小游戏**游客号，仅供本地测试。不要改成 touristappid：那是小程序游客号，工具会按小程序编译并报 app.json / SummerCompiler 错误。游客登录时导入页的 AppID 栏固定显示 touristappid，只是显示值，直接点「创建」。首次打开请用界面导入，不要用 CLI；如工具要求，须由开发者自行通过官方流程登录/配置已授权小游戏 AppID。先编译 primitive（屏幕上旋转方块），再编译 texture（2×2 PNG 纹理方块），之后编译 robot（真实 Godot 模型）；点击机器人看 Head 点头。退出/返回前后台，多次点击、滑动、多指和取消事件，验证仅合法单指 tap 才触发。检查 console 的 [Godot Lite M0]、primitive_ready / texture_ready / robot_ready、tap_play nod，若 WebGL2 不可用则报明确错误，不切换旧引擎。测试用状态在 globalThis.__THREE_LITE_M0__。

wechat native runtime 需要真实 Canvas/WebGL2、wx.getFileSystemManager、wx.createImage、RAF、触摸和 show/hide API。Three.js r163 之后 WebGLRenderer 不再支持 WebGL1；不能仅凭 H5 能跑认定微信真机可用。不能依赖早期 threejs-miniprogram（three r108）或 three-platformize（three r133）的旧适配代码。

## 验收与边界

- 支持：真实 wx Canvas 入口和明确的 WebGL2 探测；先画 primitive，后加载模型。支持 GLB 内嵌几何、唯一节点/透视摄像机、动画及 Godot 正常 KHR_lights_punctual 光源，额外只创建 sidecar ambientLight。Raycaster 处理点击；隐藏暂停/恢复重置 delta，销毁 mixer、geometry/material/texture 和绑定，加载在后台完成时须等恢复绘制再标记可玩。
- Godot 可选 GODOT_single_root 标记只在单个场景单根节点且不 required 时接受；依据 Godot 源码 modules/gltf/doc_classes/GLTFDocument.xml 中 ROOT_NODE_MODE_SINGLE_ROOT 的描述。不支持其他未知扩展；不静默降级。
- 纹理：独立的 wx.createImage 本地 PNG probe；**带纹理 GLB 明确拒绝**。r188 GLTFLoader 的内嵌图像走 Blob/URL.createObjectURL，需 M1 受控适配并真机验收。暂不支持任意 ShaderMaterial、复杂物理/UI、GDScript→TypeScript 转译、远程资源、动态 JS、Draco/KTX2、分包和发布审核。
- M0 8 MiB 单资产 / 16 MiB 总资产只是本地防误用预算，不是微信包上限；所有首玩资源实际总量、首帧/可交互时间、手机低端设备性能和审核须另测。构建产物 raw bytes ≠ CDN 压缩/实际下载量。
- Node 单测使用合成三角形 fixture，不把它当 Godot 导出。test-real.mjs 读取真实 Godot 导出数据，同版本 GLTFLoader 解析后检验唯一 Cam、方向灯数、唯一 ambient、点击→实际 Head 四元数变化，以及缺失 clip 明确失败。
- browser-smoke.mjs 使用隔离的本地 Chromium/SwiftShader WebGL2 与模拟 wx shell，运行 **生成的 game.js 原入口和同一包资产**，核验非背景像素、点击后 Nod 改变画面、前后台暂停/恢复、事件监听全部释放。不是微信 DevTools 或 iOS/Android 真机验证；虚拟时钟下毫秒值仅供诊断，不能当实际首屏性能数据。可设置 CHROME_BIN 指向本机 Chromium。
- 真实设备扫描无已连接 Android / iOS 设备，所以真机门槛仍待用户用官方开发者工具验证。

## 官方参考

- https://threejs.org/docs/pages/WebGLRenderer
- https://github.com/mrdoob/three.js/blob/r188/examples/jsm/loaders/GLTFLoader.js
- https://github.com/wechat-miniprogram/minigame-demo
- https://github.com/wechat-miniprogram/minigame-api-typings

## 2026-12-23 本地执行记录

| 最终构建 | 原始文件总字节 | 本地 Chromium WebGL2 + wx mock |
|---|---:|---|
| primitive-final | 549940 | 通过（实测渲染非背景像素） |
| texture-final | 550263 | 通过（2×2 PNG、有实际纹理像素） |
| robot-final（早期无方向灯真实 Godot fixture） | 670177 | 通过（Nod 改变画面） |
| robot-lights-final（最终含方向灯真实 Godot fixture） | 670465 | 通过（Nod 改变画面） |

7 个基础 Node 测试及两个真实 Godot fixture 各 2 个测试全部通过。最终灯光版唯一 Cam、一个 GLB DirectionalLight 和一个 sidecar ambientLight；点击触发的 Head 旋转角实测约 0.1309、0.2618、0.3927、0.5236 rad。真实构建运行原入口，4 draw calls、39913 非背景像素、Nod 后像素校验和变化；隐藏/恢复与销毁检查通过，模拟微信监听剩 0。

最终 game.js 为 661838 B，SHA-256 d29db11ff0d7e66716634d39f6e8c09c1ea69ceada0be25fa98190d0ea47a6c6；robot.glb 为 6328 B，SHA-256 fa42d5a094d1b454c7009a0dfd89cc2c68b38302debd2248f3c31ca435a3c455。构建详情和冒烟记录在 ignored dist 的 *.build-info.json / *.browser-smoke.json。

本次本机导入目录：/Volumes/space/godot-threejs-m0/integrations/threejs-minigame/runtime/dist/robot-lights-final。微信开发者工具版本 1.06.2409131，隔离 HOME CLI 无初始化 .cli、正常 HOME CLI open 报 IDE service port disabled；未开启端口、未修改设置、未登录/上传/发布。须手动打开工具并导入上面的新目录，后续按真机步骤验收。原生微信模拟器及 iOS/Android 真机均未验收，不可据本地 Chromium 结果认定兼容或正式上线。

## 微信开发者工具模拟器验证（2026-12-23 17:44）

微信开发者工具 1.06.2409131、基础库 3.18.3、游客登录，导入 dist/robot-lights-minigame-2：机器人显示，点击后点头并回正，控制台输出 primitive_ready、robot_ready、tap_play nod，无报错。上文的 robot-lights-final 等旧目录会编译失败，不要再导入。

2026-12-25：清理时误删了整个 `dist`，上文提到的 M0 构建目录、日志和冒烟记录已不存在，也没有备份。`dist/m1-step1-export` 已重新导出。

- app.json / SummerCompiler 报错：工具按工程记录的 attr.gameApp 选编译器，不看 compileType；touristappid 得不到该属性。已改用小游戏游客号。日志里的 INVALID_LOGIN 与此无关，修复后仍会出现。
- AbortController is not defined：小游戏没有该接口，three r188 的 FileLoader 构造函数会用到。installAbortController 只记录状态，不能取消请求，启用网络加载前必须替换。
- iOS / Android 真机仍未验证。
