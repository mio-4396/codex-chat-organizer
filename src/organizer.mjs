import { posix, win32 } from 'node:path';
import { isDefaultTitle } from './title.mjs';

const plain = (text, limit) => typeof text === 'string' && text === text.trim() &&
  [...text].length <= limit && /^[\p{L}\p{N}][\p{L}\p{N} ._+#&·、，-]*$/u.test(text);

export function validateConfig(config) {
  if (!plain(config?.inbox, 50) || !Array.isArray(config.categories) ||
      config.categories.length === 0) throw new Error('请配置收件箱和至少一个专题项目');
  const labels = new Set([config.inbox.toLowerCase()]);
  const prefixes = new Set();
  for (const category of config.categories) {
    const { project, prefix, topics } = category ?? {};
    if (!plain(project, 50) || !plain(prefix, 8) || !Array.isArray(topics) ||
        !topics.length || !topics.every(t => plain(t, 48))) {
      throw new Error('项目名、前缀和主题必须是简短的单行文字');
    }
    if (labels.has(project.toLowerCase()) || prefixes.has(prefix.toLowerCase())) {
      throw new Error('收件箱、专题项目名或前缀重复');
    }
    labels.add(project.toLowerCase());
    prefixes.add(prefix.toLowerCase());
  }
  return config;
}

function folder(value) {
  if (typeof value !== 'string' || !value) return null;
  if (/^(?:[A-Za-z]:[\\/]|\\\\)/u.test(value)) {
    return win32.normalize(value).replace(/\\+$/, '').toLowerCase();
  }
  if (posix.isAbsolute(value)) return posix.normalize(value).replace(/\/+$/, '') || '/';
  return null;
}

const local = t => t?.kind === 'codex' && t.hostId === 'local' && !t.archived;
const skip = reason => ({ action: 'skip', reason });

// 仅用于离线演示。实际接入时由 Codex 根据用户目标提供 category。
function suggest(categories, request) {
  const text = request.toLowerCase();
  const matches = categories.filter(c => c.topics.some(w => text.includes(w.toLowerCase())));
  return matches.length === 1 ? matches[0].project : null;
}

/** 只给当前会话返回计划，不调用桌面端，不持久化输入。 */
export function planChat(config, input) {
  const { inbox, categories } = validateConfig(config);
  const { currentId, thread, origin, parent, projects, workspace, firstRequest,
    summary, since = 0 } = input ?? {};
  if (!currentId || currentId !== thread?.id || !local(thread)) return skip('identity');
  if (!Number.isFinite(since) || !Number.isFinite(thread.createdAt) ||
      thread.createdAt <= since) return skip('too-old');
  if (input.pinned !== false || thread.pinned || input.manual || input.done ||
      input.automated || input.disabled) return skip('protected');

  const root = folder(workspace);
  if (!root || !Array.isArray(projects) || input.offline) return skip('unavailable');
  const labels = new Set([inbox, ...categories.map(c => c.project)]);
  const allowed = projects.filter(p => p?.hostId === 'local' && p.projectKind === 'local' &&
    p.projectId && labels.has(p.label) && Array.isArray(p.rootPaths) &&
    p.rootPaths.some(r => folder(r) === root));
  const unique = (key, value) => {
    const found = allowed.filter(p => p[key] === value);
    if (found.length !== 1) return null;
    const [p] = found;
    return allowed.filter(x => x.projectId === p.projectId || x.label === p.label).length === 1
      ? p : null;
  };
  const here = unique('projectId', thread.projectId);
  if (origin?.kind === 'fork') {
    if (!here && (thread.projectId != null || folder(thread.cwd) !== root)) return skip('scope');
    if (!local(parent) || !origin.parentId || parent.id !== origin.parentId ||
        parent.id === currentId) return skip('parent');
    const target = unique('projectId', parent.projectId);
    if (!target) return skip('parent');
    if (here?.projectId === target.projectId) return skip('inherited');
    return { action: 'move', threadId: currentId, projectId: target.projectId };
  }
  if (origin?.kind !== 'root' || origin.parentId != null) return skip('origin');
  if (!here) return skip('scope');
  if (typeof firstRequest !== 'string' || !firstRequest.trim() || input.unclear) {
    return skip('topic');
  }

  // 从专题项目开始时，项目选择优先。仅入口会话允许按内容转移。
  let label = here.label;
  if (label === inbox) {
    label = input.category === undefined ? suggest(categories, firstRequest) : input.category;
    if (!label) return skip('topic');
  }
  const topic = categories.find(c => c.project === label);
  const target = unique('label', label);
  if (!target || !topic) return skip('target');
  const projectId = target.projectId;
  const move = projectId !== here.projectId;
  const name = typeof summary === 'string' ? summary.trim() : '';
  const safe = name && [...name].length <= 20 &&
    !/[【】\\/\p{C}]/u.test(name) && !name.includes('://');
  const rename = !input.preserveTitle && safe && isDefaultTitle(thread.title, firstRequest);
  if (!move && !rename) return skip('unchanged');
  return {
    action: move ? (rename ? 'move-and-rename' : 'move') : 'rename',
    threadId: currentId,
    projectId,
    ...(rename ? { title: '【' + topic.prefix + '】' + name } : {})
  };
}
