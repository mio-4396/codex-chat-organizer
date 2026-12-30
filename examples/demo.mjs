import { readFile } from 'node:fs/promises';
import { planChat } from '../src/index.mjs';

const config = JSON.parse(await readFile(new URL('./categories.json', import.meta.url), 'utf8'));
const workspace = '/example/shared';
const projects = [config.inbox, ...config.categories.map(c => c.project)]
  .map((label, n) => ({
    label, projectId: 'fake-' + n, rootPaths: [workspace], projectKind: 'local', hostId: 'local'
  }));
const get = label => projects.find(p => p.label === label);
const chat = (id, label, title) => ({
  id, projectId: get(label).projectId, title, createdAt: 101, kind: 'codex', hostId: 'local'
});

const request = '请把这份会议纪要整理成行动清单';
const input = {
  currentId: 'sample', firstRequest: request, summary: '会议行动清单',
  thread: chat('sample', config.inbox, request), origin: { kind: 'root' },
  workspace, projects, pinned: false, since: 100
};

function show(label, overrides = {}) {
  const result = planChat(config, { ...input, ...overrides });
  const project = projects.find(p => p.projectId === result.projectId);
  const action = {
    'move-and-rename': '移动并改名', move: '只移动', rename: '只改名', skip: '保持原样'
  }[result.action];
  console.log([label, action, project?.label, result.title].filter(Boolean).join('  ·  '));
}

show('从收件箱开始');
show('已在专题项目', { thread: chat('sample', '协作办公', request) });
show('从写作会话分叉', {
  origin: { kind: 'fork', parentId: 'original' },
  parent: chat('original', '内容写作', '【写作】提纲'),
  thread: chat('sample', config.inbox, '【写作】提纲 (2)')
});
show('已置顶', { pinned: true });
