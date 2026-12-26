# 程序电影

用代码制作 2D 和 3D 动画。用本分支编译的编辑器，在「新建项目」窗口里有两个入口，选哪个就得到哪个样片项目：

| 入口 | 适合 | 模板 |
|---|---|---|
| **Godot 电影** | 主要出视频；可以在编辑器里预览任意一帧 | `godot_template/` |
| **Three.js 电影** | 还要在网页里播放；在浏览器里预览 | `threejs_template/` |

两个样片讲同一个故事，时间、动作和镜头的数字相同：前 10 秒 3D，后 6 秒 2D，带声音和字幕。代码不通用，换引擎要重写。用法见各自的 `README.md`。

- `shared/`：两个模板共用的配音和 `make_mp4.py`。
- `prototype/`：最早的 Three.js 小样，不会放进新项目。里面有导出 GLB、用 Blender Cycles 渲染的试验。

## 怎么改模板

模板在编译时放进编辑器，文件清单在 `editor/project_manager/project_template_builder.py`，改完要重新编译。模板的 `project.godot` 只写与默认值不同的设置，会合并进新项目。`threejs_template/vendor/three.js` 由下面的内容用 esbuild 打包而成：

```js
export * from "three";
export { OutlineEffect } from "three/examples/jsm/effects/OutlineEffect.js";
```

## 已验证（2026-12-26，仅 macOS）

- 在窗口里分别选两个入口新建项目，打开、播放、出片，都得到 1920×1080、带声音的 16 秒 MP4。
- 打乱顺序重画，两边的画面都与顺序播放一致；踩地的脚不滑动。
- 原来的「Three.js」小游戏入口仍能正常新建项目。

没有在 Windows 和 Linux 上试过。配音由 macOS 系统语音生成，公开发布前要换掉。
