# RTS_Project 游戏 BGM 编曲、自适应架构与资产需求清单（v1.0）

> **文档说明**：本文档先落盘于当前作曲工作站仓库（`KGStudio`），作为 Google Drive `RTS_Project` 中 `05_声音与触觉反馈资产规范_v1.0.md` 与 `07_Demo阶段全量资产制作Checklist_v1.0.md` 的 **BGM 与环境氛围音专项扩充规范**，后续可直接同步合并回 `RTS_Project`。  
> **关联基线**：
> - 项目形态：Godot 4.7 VR 双视角即时战略（宏观全息沙盘 `55%~60%` ↔ 7m 符文泰坦第一人称降临 `40%~45%`），单局 `10~20` 分钟，高频闪切 `6~10` 次。
> - 题材美学：**奇幻符文 × 硬核科幻融合**（首发双阵营：**星穹圣约 Star Covenant** vs **原初兽潮 Primeval Wilds**）。
> - 音频总线：Godot 全局单例 `/root/AudioManager` 五总线架构（`Master / BGM / SFX / UI / Voice`）。

---

## 1. 技术硬指标与文件红线（与 `05` 规范 100% 对齐）

| 指标 | BGM 循环 / 垂直分层 Stems | 环境底噪 (`AMB`) | 局内事件短乐句 (`Stinger`) |
| :--- | :--- | :--- | :--- |
| **入库命名** | `rts_bgm_<track>_<layer>.ogg`<br>或单轨 `rts_bgm_<slug>.ogg` | `rts_amb_<slug>.ogg` | `rts_bgm_stinger_<slug>.ogg`（或 `.wav`） |
| **封装格式** | `.ogg` (Vorbis) | `.ogg` (Vorbis) | `.ogg` (Vorbis) |
| **采样率 / 质量** | `44.1 kHz`，Vorbis `q6 ~ q8`（默认 `q7`） | `44.1 kHz`，`q6 ~ q7` | `44.1 kHz`，`q7 ~ q8` |
| **声道要求** | **立体声（Stereo）** | 2D 舱体立体声 / 3D 环境单声道 | **立体声（Stereo）** |
| **循环方式** | **严格整数小节、无缝尾音折返（Seamless Wrap）** | 无缝循环（首尾过零点平滑） | 禁循环（自然衰减尾音，含 `1~2s` 释音） |
| **综合响度（Integrated）** | **全层叠加 `-16 ~ -18 LUFS`**（推荐基准 `-17 LUFS`） | `-26 ~ -30 LUFS`（极克制底噪） | `-15 ~ -17 LUFS`（穿透但不炸耳） |
| **峰值红线（True Peak）** | **≤ `-1.0 dBTP`** | **≤ `-3.0 dBTP`** | **≤ `-1.0 dBTP`** |
| **分轨对齐硬约束** | 同一首曲子的全部 Stem **BPM、拍号、小节数、采样帧总数 100% 一致**；采用**联动归一化**（全层混音对齐 `-17 LUFS`，禁止对单层独立归一化） | — | 若用于小节线触发，标注 BPM 与前导拍（Pickup） |

> **关键频段让位法则（避开 VR 战斗与 UI 信息区）**：  
> - **宏观层（Macro）**在 `1.5 kHz ~ 4.5 kHz` 适度做 `1.5 ~ 3 dB` 轻度凹陷，避免遮蔽小队交火、磁吸选兵 `rts_tick`、建筑落成与 15 秒巨兽战争号角。  
> - **泰坦层（Titan）**允许在 `45 Hz ~ 110 Hz` 补充厚实 Sub-Bass / 战鼓低频，但仍须给 `rts_sfx_hammer_slam`（`60~100Hz` 重锤砸地）留出动态余量（配合 Godot `BGM` 总线侧链或轻压缩）。

---

## 2. Godot 4.7 自适应音乐架构设计

无需引入 Wwise / FMOD，直接利用 **Godot 4.3+ 原生自适应流资源** 搭建「**外层水平切段 + 内层垂直分层**」混合架构：

```text
AudioStreamPlayer (Bus: "BGM")
└── AudioStreamInteractive [外层：水平重排 —— 管大阶段切换，按 NEXT_BAR / NEXT_BEAT 精准对齐]
    ├── Clip 0: MainMenu / Pre-Match        (单层或双层循环)
    ├── Clip 1: Battle_Core                 (AudioStreamSynchronized · 4层垂直分层)
    │     ├── Layer 0: macro                [常驻：指挥舱宏观运营]
    │     ├── Layer 1: skirmish             [部队接战/抢矿强度 > 阈值淡入]
    │     ├── Layer 2: titan                [0.25s 闪切进 7m 泰坦视角瞬间拉起]
    │     └── Layer 3: boss                 [敌方巨兽降临后叠加决战张力]
    ├── Clip 2: Stinger_BehemothWarning     (15s 巨兽天穹裂隙过渡乐句，可选 Filler)
    ├── Clip 3: Stinger_Victory             (胜利结算，不循环)
    └── Clip 4: Stinger_Defeat              (失败结算，不循环)
```

### 2.1 Godot 引擎接入要点与避坑
1. **禁止反向嵌套**：`AudioStreamInteractive` 可以包含 `AudioStreamSynchronized`；**不要**把 `AudioStreamInteractive` 放进 `AudioStreamSynchronized` 内部（Godot 无法获取内层 Interactive 的 playback 句柄）。
2. **必须填写导入元数据**：在 Godot 的 `.ogg` 导入设置（`.import`）中填入 `bpm`、`bar_beats`（如 `4`）、`beat_count`（如 `128` 对应 32 小节 4/4 拍），否则 `TRANSITION_FROM_TIME_NEXT_BEAT` / `NEXT_BAR` 会退化为立即切换。KGStudio 导出套件时会自动生成 `bgm_meta.json` 提供精确数值。
3. **双视角平滑淡变曲线**：
   - `宏观 → 泰坦`（闪切 `0.25s`）：`Layer 2 (titan)` 在 `0.25s ~ 0.40s` 内从 `-60 dB` 推至 `0 dB`，配合 `rts_uisfx_view_blink_cut` 瞬间释放体量感；
   - `泰坦 → 宏观`（撤离）：`Layer 2 (titan)` 在 `0.80s ~ 1.20s` 内柔和淡出回 `-60 dB`，避免听感骤空；
   - `交火强度 (skirmish)`：基于 3 秒滑动窗口的战场交火密度，通过 `1.5s ~ 2.5s` 慢速 Tween 进出，防止频繁抖动。

---

## 3. 编曲风格与双阵营音色 DNA

### 3.1 四层垂直分层编曲职责（同一 BPM、同一调性）

| 分层 (`stemGroup`) | 对应游戏状态 | 推荐配器与织体 | 混音定位与密度 |
| :--- | :--- | :--- | :--- |
| **`macro`** | 宏观全息沙盘（常驻基底） | 深沉稳态 Synth Pad、脉冲低音（Pulse Bass / 8分音符轻推）、稀疏符文晶体琶音（Arp / Harp / Celesta） | 密度 `25%`，中高频克制，无强势洗脑主旋律，久听 15 分钟不疲劳 |
| **`skirmish`** | 小规模接战、抢矿与拉锯 | 短弓弦乐 Ostinato（InstVELA Spiccato / Pizzicato）、电子/军鼓脉冲打击、节奏型中音和弦推进 | 密度 `+25%`，提供清晰的推进律动与战术紧迫感 |
| **`titan`** | 玩家 7m 泰坦降临参战 | 史诗大鼓（Taiko / Timpani）、厚重圆号/长号和声托底（French Horn / Trombone / Brass）、饱满 Sub-Bass | 密度 `+30%`，全频段包裹感与物理重量感骤增 |
| **`boss`** | 敌方巨兽降临 / 最终决战 | 高张力弦乐震音（Tremolo Strings）或高音小提琴旋律线、史诗合唱质感 Pad（Pad 4 Choir）、铜管强音与高能打击加花 | 密度 `+20%`（四层全开达 `100%`），推向全曲情绪顶点 |

### 3.2 两大首发阵营听觉主题区分
- **星穹圣约（Star Covenant · 秩序科技 × 符文机甲）**：
  - 调式倾向：**D Dorian / C Minor / F# Aeolian**（庄严、理性、带微弱神圣科技光泽）。
  - 标志音色：纯净弦乐长短弓、清亮金属/晶体琶音（`fx_3_crystal` / `orchestral_harp` / `pad_7_halo`）、宏大圆号与精密 16 分音符电子脉冲。
- **原初兽潮（Primeval Wilds · 远古巨兽 × 狂暴生态）**：
  - 调式倾向：**C Phrygian / D Minor（降二级张力）**（原始压迫、凶悍、不稳定感）。
  - 标志音色：重型战鼓（`taiko_drum` / `timpani`）、低音大提琴/低音提琴（`ai_cello` / `ai_double_bass`）粗粝低音滑奏、低沉铜管咆哮与暗黑金属工业底噪（`pad_6_metallic` / `fx_6_goblins`）。

---

## 4. 全量 BGM 与氛围音资产需求清单

> **优先级说明**：`[P0 / Demo必做]` 支撑 10~15 分钟核心对局闭环；`[P1 / Demo润色]` 提升双阵营差异与完整仪式感；`[P2 / 正式版扩充]` 丰富多地图与长线可玩性。

### 4.1 环境氛围音（Ambience · 无缝循环）

| 编号 | 资产文件名 | 优先级 | 规格参数 | 听觉设计与用途 |
| :---: | :--- | :---: | :--- | :--- |
| **AMB-01** | `rts_amb_cockpit_holo_hum.ogg` | **P0** *(07已有)* | `16~24s` 无缝循环 · Stereo · `-28 LUFS` | 宏观星舰指挥舱静谧低频能源嗡鸣 + 极轻微全息投影电流底噪 |
| **AMB-02** | `rts_amb_battlefield_wind.ogg` | **P1** | `20~30s` 无缝循环 · Stereo · `-26 LUFS` | 泰坦降临态远景战场空气感（低频风声 + 远方模糊能源震颤），与宏观舱体底噪交叉切换 |

### 4.2 局内核心自适应 BGM（垂直分层套件）

| 编号 | 套件基名 / 分轨文件名 | 优先级 | 音乐规格（BPM / 拍号 / 调性 / 小节） | 精确循环时长 | 分层与使用场景 |
| :---: | :--- | :---: | :--- | :---: | :--- |
| **BGM-01** | **标准遭遇战主题（泛用核心 · 对齐 07 `skirmish_pulse`）**<br>- `rts_bgm_skirmish_pulse.ogg` *(全混兜底)*<br>- `rts_bgm_skirmish_pulse_macro.ogg`<br>- `rts_bgm_skirmish_pulse_skirmish.ogg`<br>- `rts_bgm_skirmish_pulse_titan.ogg`<br>- `rts_bgm_skirmish_pulse_boss.ogg` | **P0** | `120 BPM` · `4/4` · `D Minor / Dorian` · `32 Bars` (`128 Beats`) | `64.000s` | **Demo 主力战斗曲**。4 层垂直同步，覆盖开局运营、抢矿交火、泰坦高频闪切与巨兽降临决战全流程。 |
| **BGM-02** | **主菜单与战前编组主题**<br>- `rts_bgm_main_menu.ogg` | **P0** | `90 BPM` · `4/4` · `D Minor` · `24 Bars` (`96 Beats`) | `64.000s` | 宏大深邃的星舰全息厅氛围，包含 4 小节缓入与稳定循环主体，奠定奇幻符文 × 科幻第一印象。 |
| **BGM-03** | **星穹圣约专属战场套件**<br>- `rts_bgm_covenant_{macro,skirmish,titan,boss}.ogg` | **P1** | `116 BPM` · `4/4` · `E Dorian` · `32 Bars` (`128 Beats`) | `66.207s` | 玩家选星穹圣约时的专属主题，强化晶体脉冲、秩序弦乐与圆号史诗感。 |
| **BGM-04** | **原初兽潮专属战场套件**<br>- `rts_bgm_wilds_{macro,skirmish,titan,boss}.ogg` | **P1** | `128 BPM` · `4/4` · `C Phrygian` · `32 Bars` (`128 Beats`) | `60.000s` | 玩家选原初兽潮时的专属主题，突出太古战鼓、低音弦乐驱动与压迫低频。 |
| **BGM-05** | **后期总攻 / 残局高潮变奏**<br>- `rts_bgm_endgame_{macro,titan,boss}.ogg` | **P2** | `132 BPM` · `4/4` · `D Minor` · `32 Bars` (`128 Beats`) | `58.182s` | 对局进入 10 分钟后或任一方主基地血量 < 50% 时通过 `AudioStreamInteractive` 切入。 |

### 4.3 局内事件短乐句（Stingers · 不循环）

| 编号 | 资产文件名 | 优先级 | 音乐规格 | 时长 | 触发时机与编曲要点 |
| :---: | :--- | :---: | :--- | :---: | :--- |
| **STG-01** | `rts_bgm_stinger_match_start.ogg` | **P1** | `120 BPM` · `D Minor` · `2 Bars` | `4.0~5.5s` | 对局倒计时结束沙盘点亮瞬间，迅速落定并自然衔接入 `BGM-01 macro`。 |
| **STG-02** | `rts_bgm_stinger_behemoth_rift.ogg` | **P0** | `120 BPM` · `D Minor` · `2 Bars` | `4.0~6.0s` | 配合 `15s` 天穹裂隙预警号角叠加播放的暗黑铜管/低频上升转场（Riser + Hit），自然推入 `boss` 层。 |
| **STG-03** | `rts_bgm_stinger_victory.ogg` | **P0** | `100 BPM` · `D Major` (Picardy 升大调) · `4 Bars` | `9.0~11.0s` | 摧毁敌方主基地：由 D 小调昂扬解决至 D 大调辉煌铜管 + 弦乐与晶体余韵。 |
| **STG-04** | `rts_bgm_stinger_defeat.ogg` | **P0** | `84 BPM` · `D Minor` · `4 Bars` | `10.0~12.0s` | 己方主基地陷落：低沉大提琴/圆号下行终止，庄重收尾不刺耳。 |

---

## 5. 使用 `KGStudio` 制作与交付的标准工作流

1. **建工程**：在 KGStudio 中新建项目（或使用 **RTS 分层 BGM 起手模板**），设定目标 BPM（如 `120`）、拍号 `4/4`、调性 `D minor`，并打开 **Loop** 设置精确循环区间（如第 `1 ~ 32` 小节）。
2. **分层编曲**：为每条轨道指定 **Stem 分组**（`macro` / `skirmish` / `titan` / `boss`）。
   - 推荐将主奏弦乐轨设为 **AI 弦乐（InstVELA）**（如 `AI Violin` / `AI Cello` / `AI Double Bass`）并在钢琴卷帘设置长弓/跳弓/拨弦演奏法。
3. **动态验收**：播放时点击顶部 **RTS 分层试听条**（`Macro` → `Skirmish` → `Titan` → `Boss`），选择 `0.25s` 闪切淡变模拟真实 VR 视角切换，检查各层叠加是否清晰、不糊、不抢中高频。
4. **一键导出入库包**：
   - 打开 **导出 → 导出游戏音频 / BGM 套件...**；
   - 选择预设 **「RTS 分层 BGM 套件 (.zip)」**（默认启用 **Loop 区间 + 无缝尾音折返 + 联动归一化 `-17 LUFS / -1.0 dBTP` + `.ogg q7` + `bgm_meta.json`**）；
   - 解压生成的 `.ogg` 文件直接放入 `RTS_Project` 的 `inbox/`，参照 `bgm_meta.json` 填写 Godot 导入的 `bpm / bar_beats / beat_count` 即可无缝上线。
