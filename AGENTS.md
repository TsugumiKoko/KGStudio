# KGStudio 作曲

给在这个仓库里写、改游戏 BGM 的 agent。先读下面的文档，再动音符。不要只靠交接清单里的技术规格写一块和弦。

## 先读

作曲固定用高级模式，只读 `public/prompts/system_advanced.md`。不要读 `system.md` 或 `system_compact.md`。内置助手会把「设置 → 模板」里的自定义指令接在系统提示词后面（`ADDITIONAL INSTRUCTIONS`）。外部 agent 用 MCP 时不会自动带上这些文字，必须自己读。

| 文档 | 何时读 |
| --- | --- |
| `public/prompts/system_advanced.md` | 乐理、声部进行、鼓组音高、循环、分层、让频，以及 tick 时间（960 / 四分音符）和 JSON 读谱。 |
| `src/constants/promptPresets.ts` 里的 `RTS_PROJECT_BGM_CUSTOM_INSTRUCTIONS` | 当前 RTS 曲子。设置里的名称是「RTS_Project 自适应 BGM 需求规范」，配置键 `templates.custom_instructions`。 |
| `docs/GAME_BGM_COMPOSITION_GUIDE.md` | 循环接缝、防疲劳、垂直分层，以及场景 1 起的分步写法。 |
| `docs/RTS_PROJECT_BGM_SPEC.md` | 响度、峰值、命名、分层职责和曲目清单。 |
| `D:\Dev\godotVR_RTS\doc\08_BGM自适应音乐管线交接文档_v0.1.md` | `bgm_meta.json` 契约、测试曲 T1–T5、Godot 能导入的字段。 |

## 写之前

1. 本地要跑着 `npm run dev:mcp`，浏览器开着 `http://127.0.0.1:5173/kgstudio/`，并在 **设置 → MCP** 打开「允许 MCP 请求」。工作区入口是 `.cursor/mcp.json` 的 `http://127.0.0.1:5173/mcp`。
2. 把助手模式设成高级模式再写。本地浏览器 LLM 会强制高效模式，那种模式下没有这套乐理工具契约。音符的 `start` / `length` 用绝对 tick，不要改成四分音符再传给工具。
3. 确认 `templates.custom_instructions` 里已经是 RTS 简报。没有就从 `promptPresets.ts` 载入，不要手写一份简写版。
4. 先 `list` 当前轨道和乐器，再写。科幻合成器、AI 弦乐、自定义采样先 `describe_instrument`，只在返回的音域里写。
5. 看用户刚换过的乐器。轨名可能还是旧的，以当前乐器为准，按这个音色重写，不要沿用上一种音色的音型和音区。

## 怎么写

- 同一首分层曲的每一层共用 BPM、调性、和弦和小节数。循环用 `set_loop_range`（1-based，含首尾）。最后 1–2 小节要能级进回到第 1 拍，循环点不要砸吊镲，文件本身不要做首尾淡入淡出。
- 宏观层不要洗脑主旋律。1.5–4.5 kHz 留给音效；铺底用低通和混响，不要靠事后猛切 EQ。
- 强拍落在当前和弦音上。经过音、邻音放在弱拍，用来把乐句连到下一个和弦。
- 弦乐写连奏旋律和慢一倍的内声部，声部级进或保留共同音。铜管写中音区的长句子，让乐器自己转过去，不要每两拍重击一个三和弦。低音乐器不要写它们发不响的极低持续音。
- 鼓组音高以 `system_advanced.md` 里的对照表为准（底鼓 C2、军鼓 D2、闭镲 F#2）。
- **不要用 CC11 做呼吸**：这个 app 的播放不调度 CC 事件，只有导出渲染读过它，写了的曲线在试听里听不见、还会让导出和试听不一致。要乐句起伏用 `update_track_automation` 的 `volume` 车道，并且**减去均值**只留起伏，别把整轨压低。
- 导出用弹窗预设：分层循环 BGM、Stinger（不循环、约 -16 LUFS）、环境底噪（无缝循环、约 -28 LUFS）。元数据字段以交接文档第 4 节为准，不要写 Godot OGG 没有的循环终点。
