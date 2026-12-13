# projects/ — 工程源码目录

KGStudio 的音乐工程**直接存这里**，跟代码一起进 git。
没有导出步骤：应用里每保存一次，开发服务器就把 `project.json` 落到 `projects/<工程名>/`。

## 目录结构

每个工程一个文件夹，跟浏览器 OPFS 里的布局完全一致：

```
projects/<工程名>/
  project.json    # 音符 / 轨道 / 和弦轨 / 标记 / FX / 自动化 / 音量声像 / 循环范围
  meta.json       # 名称 + createdAt / updatedAt
```

`project.json` 是纯文本（`instanceToPlain(KGProject)` 的 JSON，2 空格缩进），
所以 `git diff` 能直接看出改了哪几个音、哪个音符的力度变了。

## 怎么工作

**写**：`KGProjectStorage.save()` 在写完 OPFS 之后，往开发服务器的
`POST /__kgstudio__/project-sync` 发一份 `project.json`，Node 侧原子写入
`projects/<工程名>/project.json`（先写 `.tmp` 再 rename）。

**读**：开发服务器同时暴露 `GET /__kgstudio__/projects`（列表）和
`GET /__kgstudio__/projects/<工程名>`（单个工程的 JSON）。应用打开工程列表时会
合并「本机 OPFS」和「仓库目录」两份 —— 所以**换一个浏览器（例如 Chrome）连同一个
dev server，就能直接看到并打开仓库里的工程**，不需要导入。

- 打开仓库里的工程时，如果本机 OPFS 里没有同名工程，会直接从 `projects/` 读；
  之后在这个浏览器里保存，会写进本机 OPFS 再镜像回 `projects/`。
- 两边都有同名工程时，列表里以本机 OPFS 的那条为准（避免刚改的内容被旧文件盖掉）。
- 触发时机：所有走 `storage.save()` 的路径 —— 工具栏保存、`Save As Copy`、
  改名保存、MCP 的 `save_project`。**不保存就不落盘。**
- 只在开发服务器生效（`command === 'serve'`），代码里由 `import.meta.env.DEV`
  保护 + 失败静默。`vite build` 产物不含这条通道。
- `vite.config.ts` 把 `**/projects/**` 加进了 `server.watch.ignored`，
  否则每次保存写盘都会触发一次 HMR 重载。

实现：`build/projectSyncPlugin.ts` + `src/core/io/KGProjectStorage.ts` 的 `mirrorToRepo()`。

## 换机器 / 备份

1. `git clone` 下来，`npm install`，`npm run dev:mcp`。
2. 打开 `http://127.0.0.1:5173/kgstudio/`，工程列表里直接就能看到 `projects/` 下的工程
   （`GET /__kgstudio__/projects` 提供的），点开即可 —— 不用导入。
3. 之后在这台机器上编辑，保存就会写回同一份文件。

## 已知边界

- **一个工程同一时间只在一个浏览器里编辑。** 两个浏览器各自有 OPFS 副本，
  保存是"后写覆盖"磁盘文件，没有冲突检测。
- **只同步 JSON，不同步 `media/`。** 工程里如果用了导入的采样 / 音频素材，那些二进制文件
  仍在 OPFS 里，不进 git。当前所有工程都是纯 MIDI，没这个问题；真要用音频素材，需要另配。
- 文件删除、改名不会自动同步 —— `projects/` 下残留的旧文件夹要手动 `git rm`。
  在仓库条目上点「删除」只会删本机 OPFS 副本，删不掉磁盘文件。
- 这是**开发期**的镜像。别把 `projects/` 当成运行时数据目录，跑 `npm run preview` 时不生效。
- MCP 桥接同时只认一个标签页：Chrome 和预览面板都开着时，后连的那个不会被 MCP 接管。
