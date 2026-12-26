# 程序电影（Godot）

一部 16 秒的样片：前 10 秒 3D，后 6 秒 2D。人物、场景、动作、镜头和灯光都由代码生成，改代码就是改片子。

## 看

- 打开 `film.tscn`，选中 `Film`，改检查器里的 `Frame`，就能看任意一帧。前 240 帧在 3D 视图看，之后的在 2D 视图看。
- 点右上角的「运行项目」从头播放，播完自动关闭。

## 改

| 文件 | 内容 |
|---|---|
| `film.gd` | 两段的顺序、声音、字幕 |
| `classroom.gd` | 3D 段：教室、灯光、镜头、表演；`cue` 是时间表（秒） |
| `street.gd` | 2D 段：樱花路和侧面人物；`cue` 是时间表（秒） |
| `actor.gd` | 3D 演员的造型、表情和姿势 |
| `shapes.gd` | 形状、材质、缓动、手臂和走路的算法 |

画面只由帧号决定。请不要用累加的变量或不固定的随机数，否则预览和成片会不一样。

## 出片

1. 点右上角的胶片图标，勾选「启用 Movie Maker 模式」，再运行项目。图片和声音会写进 `output/`。
2. 用 Blender 转成 `output/film.mp4`（在项目文件夹里运行，macOS 上的 Blender 在 `/Applications/Blender.app/Contents/MacOS/Blender`）：

```bash
Blender -b --factory-startup -P make_mp4.py
```

`godot --path . -- --check` 会检查帧顺序、脚步滑动等。

## 注意

需要支持 Forward+ 的显卡。`sound/` 里的配音是 macOS 系统语音生成的，只用于演示，公开发布前请换成自己的配音。
