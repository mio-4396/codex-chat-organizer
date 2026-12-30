# 开发接口

[返回首页](../README.md) · [完整离线演示](../examples/demo.mjs)

在已克隆的仓库中，运行 `node examples/demo.mjs`，或从 `src/index.mjs` 导入以下命名导出。所有函数均为本地操作。`planChat` 只返回计划，不会执行桌面端写入。

## planChat(config, input)

```js
import { planChat } from './src/index.mjs';

const config = {
  inbox: '入口',
  categories: [{ project: '产品设计', prefix: '设计', topics: ['交互原型'] }]
};
const projects = ['入口', '产品设计'].map((label, n) => ({
  label,
  projectId: 'sample-' + n,
  hostId: 'local',
  projectKind: 'local',
  rootPaths: ['/example/workspace']
}));
const request = '帮我检查交互原型';
const result = planChat(config, {
  workspace: '/example/workspace',
  projects,
  currentId: 'sample-thread',
  thread: {
    id: 'sample-thread',
    hostId: 'local',
    kind: 'codex',
    createdAt: 101,
    projectId: 'sample-0',
    title: request
  },
  since: 100,
  pinned: false,
  origin: { kind: 'root' },
  firstRequest: request,
  category: '产品设计',
  summary: '检查交互原型'
});
console.log(result);
```

示例会返回以下计划。

```json
{
  "action": "move-and-rename",
  "threadId": "sample-thread",
  "projectId": "sample-1",
  "title": "【设计】检查交互原型"
}
```

| 参数 | 含义 |
| --- | --- |
| `workspace`、`projects` | 绝对工作目录和完整的实时本地项目列表。`rootPaths` 中至少一项必须等于该目录。 |
| `currentId`、`thread` | 当前身份和对应的单条未归档记录。ID 必须相符。 |
| `since` | 以秒计的启用时间。只处理严格晚于该时间的会话。演示默认值为 0，真实接入应明确设置。 |
| `pinned` | 已确认未置顶时传 `false`。省略或传 `true` 均跳过。 |
| `origin`、`parent` | 普通会话传 `{ kind: 'root' }`。分叉传 `{ kind: 'fork', parentId }` 和经过核实的直接父会话对象。未知来源传 `{ kind: 'unknown' }`。 |
| `firstRequest` | 已解码的首条用户请求，去掉系统说明、环境信息和项目指令。 |
| `category` | 入口会话的目标项目名。提供已确认的语义判断。传 `null` 表示暂不确定。省略时仅在关键词唯一命中一个分类时推荐该类。 |
| `summary` | 调用方生成的短标题正文，不含前缀，最多 20 个字符。请自行去除个人信息。省略或无效时不改名。 |
| `disabled`、`manual`、`automated`、`done`、`offline` | 任一为真都停止，分别表示禁用、已手动调整、自动任务或子代理、已完成、离线。 |
| `unclear`、`preserveTitle` | 前者让普通会话等待主题明确，后者仅保护标题。 |

返回的 `action` 为 `skip`、`move`、`rename` 或 `move-and-rename`。跳过时还会给出 `reason`。调用方负责识别用户手动修改、置顶、归档和已完成状态。执行前重新比对最新身份、项目及标题，完成移动并确认项目后才应用标题。若数据已变化，应放弃旧计划。

## isDefaultTitle(title, firstRequest)

传入两个字符串，返回布尔值。函数处理首尾及连续空白、末尾省略号及受限的 Windows 路径差异。它无法知道用户是否曾手动改名。分叉、置顶、手动指定标题等检查应由调用方先完成。

## readOrigin({ home, threadId })

异步函数。`home` 是本地 Codex 主目录，`threadId` 为当前会话 UUID。可从桌面端明确的来源字段得到结果时优先使用该字段。仅在需要本地判断时使用此函数。

- 返回 `{ kind: 'root' }`、`{ kind: 'fork', parentId }` 或 `{ kind: 'unknown', reason }`。
- 查找 `sessions` 下与 ID 精确对应的记录，解析首行元数据，首行上限 1 MiB。支持会话根目录为目录联接，不向下跟随子目录链接。
- 文件缺失、重复、已压缩、不支持或无法安全识别时，保留原状。不要将父会话 ID 或本机日志公开发布。

`node bin/organize.mjs origin` 从环境读取 `CODEX_THREAD_ID` 和 `CODEX_HOME`。缺少后者时默认使用用户目录下的 `.codex`。来源未知时退出码为 2。

## validateConfig(config) 与 renderInstructions(config, { since })

前者校验项目名、前缀和主题词，校验成功时返回原始对象，错误时抛出异常。后者将同一份配置和默认标题识别函数渲染成 Markdown 字符串。`since` 为 0 或省略时不写入具体的时间戳。通过 CLI 的 `install` 命令生成时使用当前时间。
