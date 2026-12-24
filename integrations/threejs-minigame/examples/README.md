# 示例

## catch-the-robot（点中机器人）

一个能玩完一局的小游戏：点按钮开始，20 秒内点中跑动的机器人 10 次就赢，之后可以再来一局。

用本分支编译的编辑器导入 `catch-the-robot/project.godot`，选预设 WeChat Mini Game 导出到项目文件夹之外，再用微信开发者工具打开。在 Godot 里点「运行」只能看到场景，玩法要在开发者工具里试。

| 想看什么 | 在哪里 |
| --- | --- |
| 输赢规则（次数、时间、速度） | `game/rules.ts` |
| 开始、移动、点中、结束、再来一局 | `game/main.ts` |
| 跑、被点中、胜利、失败的动画 | `main.tscn` 中 `Robot/AnimationPlayer` |
| 固定在屏幕上的倒计时条、得分格和按钮 | `main.tscn` 中 `Cam` 下面的节点 |

几个可以照搬的做法：

- 代码只移动 `Robot`，动画只动它下面的 `Model`，两者不会互相覆盖。
- 得分格是隐藏的模板，用 `clone()` 复制出一排。
- 第一版还没有文字，所以用条、格子和图标表示时间、得分和按钮。

`addons/wechat_lite` 是指向 `demo/addons/wechat_lite` 的符号链接。Windows 上如果 Git 没有还原符号链接，请把那个文件夹复制过来。
