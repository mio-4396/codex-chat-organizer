import test from 'node:test';
import assert from 'node:assert/strict';
import { planChat, validateConfig } from '../src/organizer.mjs';

const config = {
  inbox: '收件箱',
  categories: [
    { project: '软件开发', prefix: '开发', topics: ['单元测试', 'Node.js'] },
    { project: '文字编辑', prefix: '写作', topics: ['润色', '校对'] },
  ],
};
const project = (projectId, label, root = 'X:/Demo/Work') => ({
  projectId, label, rootPaths: [root], hostId: 'local', projectKind: 'local',
});
const inbox = project('dev.inbox', config.inbox);
const coding = project('dev.code', '软件开发');
const writing = project('dev.words', '文字编辑');
const firstRequest = '请为解析器补充单元测试';
const thread = {
  id: 'demo.child', kind: 'codex', hostId: 'local', createdAt: 101,
  projectId: inbox.projectId, title: firstRequest,
};
const input = {
  workspace: 'x:\\demo\\work\\', projects: [inbox, coding, writing],
  currentId: thread.id, thread, since: 100, origin: { kind: 'root' },
  pinned: false, firstRequest, summary: '解析器测试',
};
const fork = {
  origin: { kind: 'fork', parentId: 'demo.parent' },
  parent: { ...thread, id: 'demo.parent', createdAt: 1, projectId: writing.projectId },
};
const plan = (fields = {}, changes = {}) =>
  planChat(config, { ...input, ...fields, thread: { ...thread, ...changes } });
const moveTo = p => ({ action: 'move', threadId: thread.id, projectId: p.projectId });
const skip = (reason, fields, changes) =>
  assert.deepEqual(plan(fields, changes), { action: 'skip', reason });

test('入口按唯一主题移动并补标题，盘符大小写及分隔符差异不影响匹配', () => {
  assert.deepEqual(plan(), {
    ...moveTo(coding), action: 'move-and-rename', title: '【开发】解析器测试',
  });
});

test('显式分类优先于演示关键词，仅使用实时项目 ID', () => {
  const renamed = { ...writing, projectId: 'dev.words.new' };
  assert.deepEqual(plan({
    category: writing.label, projects: [inbox, coding, renamed], summary: '测试文案校对',
  }), {
    ...moveTo(renamed), action: 'move-and-rename', title: '【写作】测试文案校对',
  });
});

test('直接在专题中创建时保留项目，仍为截断的默认标题补前缀', () => {
  assert.deepEqual(plan({ category: coding.label }, {
    projectId: writing.projectId, title: '请为解析器…',
  }), {
    ...moveTo(writing), action: 'rename', title: '【写作】解析器测试',
  });
});

test('保留自定标题和已有前缀，入口仍然允许归类', () => {
  for (const title of ['私人笔记', '【写作】私人笔记']) {
    assert.deepEqual(plan({}, { title }), moveTo(coding));
    skip('unchanged', {}, { title, projectId: coding.projectId });
  }
  assert.deepEqual(plan({ preserveTitle: true }), moveTo(coding));
});

test('标题正文允许 20 个 Unicode 字符，超长、路径和多行摘要只移动', () => {
  const summary = '🌿'.repeat(20);
  assert.equal(plan({ summary }).title, '【开发】' + summary);
  for (const invalid of [
    summary + '字', '', '  ', '重复【前缀】', 'X:\\Demo\\file', '说明\n下一行',
    'https://example.invalid', 'a\u200bb',
  ]) {
    assert.deepEqual(plan({ summary: invalid }), moveTo(coding));
  }
});

test('分叉优先继承原项目，即使原会话早于启用时间且消息不足也不改标题', () => {
  const before = structuredClone(fork);
  assert.deepEqual(plan({
    ...fork, firstRequest: '继续', unclear: true, category: coding.label,
  }, { title: '【开发】样例 (2)' }), moveTo(writing));
  assert.deepEqual(fork, before);
  assert.deepEqual(plan(fork), moveTo(writing));
  skip('inherited', fork, { projectId: writing.projectId });
});

test('原会话仍在入口时，分叉从专题回到入口，不能根据内容重分', () => {
  assert.deepEqual(plan({
    ...fork, parent: { ...fork.parent, projectId: inbox.projectId },
  }, { projectId: coding.projectId }), moveTo(inbox));
});

test('未分配项目的分叉须能确认工作目录', () => {
  assert.deepEqual(plan(fork, { projectId: null, cwd: 'X:/Demo/Work' }), moveTo(writing));
  skip('scope', fork, { projectId: null, cwd: 'X:/Demo/Elsewhere' });
});

test('来源缺失、矛盾、自引用或原会话不受管时拒绝猜测', () => {
  skip('origin', { origin: undefined });
  skip('origin', { origin: { kind: 'root', parentId: fork.parent.id } });
  skip('parent', { ...fork, parent: undefined });
  skip('parent', { ...fork, parent: { ...fork.parent, id: 'demo.unrelated' } });
  skip('parent', { origin: { kind: 'fork', parentId: thread.id }, parent: thread });
  for (const patch of [{ hostId: 'remote' }, { archived: true }, { projectId: 'dev.other' }]) {
    skip('parent', { ...fork, parent: { ...fork.parent, ...patch } });
  }
});

test('无匹配、多主题和明确未定时不移动', () => {
  for (const text of ['', '继续', '润色单元测试报告']) skip('topic', { firstRequest: text });
  skip('topic', { category: null });
  skip('topic', { unclear: true });
  skip('target', { category: '未登记项目' });
});

test('目标必须存在且唯一，重名、重复 ID 或同名异地均不移动', () => {
  for (const projects of [
    [inbox], [inbox, coding, { ...coding, projectId: 'dev.copy' }],
    [inbox, coding, { ...writing, projectId: coding.projectId }],
    [inbox, { ...coding, rootPaths: ['X:/Demo/Work/Elsewhere'] }],
    [inbox, { ...coding, hostId: 'remote' }],
    [inbox, { ...coding, projectKind: 'cloud' }],
  ]) skip('target', { projects });
  skip('scope', { projects: [coding, writing] });
  skip('scope', { projects: [inbox, coding, { ...inbox, projectId: 'dev.copy' }] });
});

test('允许关联多个目录，POSIX 工作区区分大小写', () => {
  const projects = [
    { ...inbox, rootPaths: ['/demo/space/'] },
    { ...coding, rootPaths: ['/demo/primary', '/demo/space'] },
  ];
  assert.equal(plan({ projects, workspace: '/demo/space' }).projectId, coding.projectId);
  skip('scope', { projects, workspace: '/demo/Space' });
});

test('身份、离线、归档和工作区校验先于归类', () => {
  skip('identity', { currentId: 'demo.other' });
  for (const patch of [{ kind: 'other' }, { archived: true }, { hostId: 'remote' }]) {
    skip('identity', {}, patch);
  }
  for (const fields of [{ workspace: 'relative' }, { offline: true }, { projects: null }]) {
    skip('unavailable', fields);
  }
});

test('保护手动调整、置顶、已完成、自动任务、禁用及置顶状态未知的会话', () => {
  for (const fields of [
    { manual: true }, { pinned: true }, { pinned: undefined }, { done: true },
    { automated: true }, { disabled: true },
  ]) {
    skip('protected', fields);
    skip('protected', { ...fork, ...fields });
  }
  skip('protected', {}, { pinned: true });
});

test('当前会话时间必须严格晚于启用时间，拒绝非法时间值', () => {
  for (const createdAt of [99, 100, NaN, '101', undefined]) skip('too-old', {}, { createdAt });
  skip('too-old', { since: Infinity });
});

test('配置校验拒绝重复项目、重复前缀、空主题和多行项目名', () => {
  for (const patch of [
    { project: inbox.label }, { project: writing.label }, { prefix: '写作' },
    { topics: [] }, { project: '多行\n文本' },
  ]) {
    assert.throws(() => validateConfig({
      ...config, categories: [{ ...config.categories[0], ...patch }, config.categories[1]],
    }));
  }
});
