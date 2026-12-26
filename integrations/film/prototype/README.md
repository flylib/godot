# 程序电影小样（一次性原型，2026-12-26）

10 秒短片，角色、教室、动作、表情、镜头和灯光都由 Three.js 代码生成，不用外部模型。方案见 `../../threejs-minigame/docs/film-plan.md`。

- `actor.ts`：角色的造型和骨架计算
- `film.ts`：这部片子，改里面的数字就能改片
- `page.ts`、`run.mjs`：在 Chrome 里逐帧出图、检查、写出 `film.glb`
- `cut.py`：用 Blender 合成带声音和字幕的 MP4
- `blender_frames.py`：用 Blender Cycles 渲染 `film.glb` 的三帧

只在 macOS 上试过。先把本目录复制到一个工作目录，用 `say -v Tingting -o call.wav --data-format=LEI16@48000 "小美！"` 和 `line.wav`（“咦？你是谁呀？”）生成两句配音，再运行（两个目录都用绝对路径）：

    node run.mjs 工作目录 runtime目录 '{"size":[1920,1080],"all":true,"check":true,"bake":true}' frames
    Blender -b --factory-startup -P cut.py -- 工作目录
