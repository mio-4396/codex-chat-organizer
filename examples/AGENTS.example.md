# Codex 本地会话整理

在当前会话首次回复前检查来源。普通新会话在主题首次明确时分别核对项目和标题。分叉仅继承直接原会话的项目，保留完整标题和编号。

## 范围

- 仅处理本 ID 一次，包括普通聊天和独立新建的会话。跳过子代理、定时任务、置顶、归档及用户明确要求不整理或不调用工具的情况。只处理启用后新建的会话。不能确认是否为新会话时，停止整理。
- 新建时选定专题项目只跳过移动，仍须检查默认标题。创建后用户手动调整过的会话保持现状。未完成时只补缺失步骤，完成后不随话题变化重新分配。
- 只使用当前会话能调用的 Codex 桌面工具。接口不可用、离线、项目未加载、身份不清或权限不足时停止整理并继续回答用户。不得改写客户端数据库、修改其他会话或重建侧栏分组。

## 核对身份与分叉

1. 从环境变量 `CODEX_THREAD_ID` 读取当前 ID。先调用 `mcp__codex_app__list_projects({})` 和 `mcp__codex_app__list_threads({mode:"recent",limit:50})` 精确匹配。若提供 `functions.exec`，先在 `ALL_TOOLS` 查找上述工具，再用 `tools` 调用。需要查历史时使用 `mode:"history",source:"codex",hostId:"local",archived:false,limit:50`，将返回的 `nextCursor` 作为下一页的 `cursor`。不按标题或时间猜 ID。检查 `pinnedThreads` 和置顶区成员。
2. 仅限 `kind=codex` 的本地会话。只匹配 `projectKind=local`、`hostId=local` 且 `rootPaths` 包含本规则所在工作区根目录的下表项目与入口。规范路径分隔符，在 Windows 下忽略盘符路径大小写。按项目名唯一匹配，再用实时 `projectId` 核对。项目重名、缺失或工作区不一致时，停止移动。
3. 优先用明确的 `forkedFromId` 或 `forked_from_id`。无此字段时，在 `CODEX_HOME` 下的 `sessions` 中定位唯一的 `rollout-*-<当前ID>.jsonl`。默认主目录是用户目录下的 `.codex`。只解析首行 `session_meta`，要求 `payload.id` 与当前 ID 相同，读取 `payload.forked_from_id`。找不到、重复、压缩未能读取、标识冲突或来源指向自身时停止。不得用编号猜测分叉。
4. 确认是分叉后，即使只说“继续”，也通过来源 ID 查直接原会话，以它的实时项目为目标。若分叉尚未分配项目，须确认当前工作目录与工作区根目录一致。来源和目标必须属于上述范围，父会话不受启用时间限制。同项目直接结束，否则复查后只移动分叉。任何分叉都不改标题、不按正文重新分类、不动原会话。

## 普通会话

入口项目是 **收件箱**。普通会话只从此入口移出。直接在专题项目创建时，使用所选项目的前缀，不按主题转移。

| 项目 | 标题前缀 | 示例主题 |
| --- | --- | --- |
| 软件开发 | 【开发】 | 程序设计、接口调试、自动化测试、代码审查 |
| 产品设计 | 【设计】 | 界面设计、交互原型、排版、用户体验 |
| 内容写作 | 【写作】 | 文章、翻译、校对、文案 |
| 数据分析 | 【数据】 | 数据清洗、统计分析、可视化、指标口径 |
| 学习笔记 | 【学习】 | 课程笔记、概念解释、复习计划、习题 |
| 协作办公 | 【办公】 | 会议纪要、项目排期、周报、任务分配 |
| 设备维护 | 【设备】 | 操作系统、磁盘空间、文件管理、网络排查 |
| 旅行计划 | 【旅行】 | 路线安排、出游预算、行李清单、景点选择 |

结合首个明确请求、附件与主要交付物选择一个最具体的项目。单纯问候暂缓，避免只因使用某种软件就按软件类别分配。若主题明确但没有合适项目，先留在入口，简短建议新项目及前缀。等用户建好本地项目并补充映射后再补迁。禁止擅自扩大目录权限。

## 执行与复核

- 每次写入前重新核对当前 ID、项目、标题、置顶和用户手动调整情况。若有变化暂停。需要移动时调用 `mcp__codex_app__move_thread_to_project({threadId:当前ID,source:"codex",hostId:"local",projectId:目标ID})`。回读确认已到目标项目。移动失败时不使用目标前缀，稍后只补未完成的步骤。
- 普通会话即使无需移动也必须检查标题。已有分类前缀、用户自定或指定保留的标题不动。传入解码后的标题和第一条真实用户请求，排除环境信息和项目指令。以下函数只判断默认标题，不得对消息整体反转义。路径例外仅适用于明确的 Windows 盘符路径，代码、网址、UNC 或边界不清时不使用该例外。

```javascript
function isDefaultTitle(title, firstRequest) {
  if (typeof title !== 'string' || typeof firstRequest !== 'string') return false;
  const clean = text => text.trim().replace(/\s+/gu, ' ');
  const t = clean(title);
  const q = clean(firstRequest);
  if (!t || !q || /^【[^】]*】/u.test(t)) return false;

  const prefix = t.replace(/(?:…|\.{3})$/u, '').trimEnd();
  const matches = text => t === text ||
    (prefix !== t && prefix !== '' && text.startsWith(prefix));
  if (matches(q)) return true;

  // 路径例外只针对首条消息。遇到网址、代码、正则等歧义文本时不做转换。
  if (!q.includes('\\\\') || /:\/\/|[\x60={}<>;]|\w+\s*\(|正则|\bregex(?:p)?\b/iu.test(q)) return false;
  const path = /(?<![\w\\])(?:"[A-Za-z]:\\[^"]+"|'[A-Za-z]:\\[^']+'|“[A-Za-z]:\\[^”]+”|‘[A-Za-z]:\\[^’]+’)|(?:^|[\s(（:：,，])[A-Za-z]:\\[^\s"'“”‘’(),，。；！？（）]*/gu;
  const normalized = q.replace(path, part => {
    if (/\\{3}|[/*?|]/u.test(part)) return part;
    return part.replace(/\\\\/g, '\\');
  });
  return matches(normalized);
}
```

- 仅在以上检查通过且 `isDefaultTitle` 返回 true 时，调用 `mcp__codex_app__set_thread_title({source:"codex",threadId:当前ID,title:"【类别】简短标题"})`。标题正文概括对象和任务，最多 20 字，不包含绝对路径、凭据或敏感信息。只用一对方括号。
- 回读当前会话确认项目与标题。同步延迟时先重查。只有原标题仍为默认值、未发生其他变化时最多重试一次改名。只在需要用户采取行动时说明阻碍，不把整理细节带入正文。
