import { constants } from 'node:fs';
import { lstat, open, opendir, realpath } from 'node:fs/promises';
import { join } from 'node:path';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validId = value => typeof value === 'string' && uuid.test(value);
const unknown = reason => ({ kind: 'unknown', reason });
const maxHeaderBytes = 1024 * 1024;

// sessions 本身可以是目录联接。进入后只遍历真实目录，不跟随子目录链接。
async function locate(home, threadId) {
  const dirs = [await realpath(join(home, 'sessions'))];
  const pattern = new RegExp('^rollout-.+-' + threadId + '\\.jsonl(\\..+)?$', 'i');
  let match;
  while (dirs.length) {
    const dir = dirs.pop();
    const entries = await opendir(dir);
    for await (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        dirs.push(path);
        continue;
      }
      const hit = pattern.exec(entry.name);
      if (!hit) continue;
      if (match) return unknown('duplicate');
      if (hit[1]) return unknown('unsupported-format');
      if (!entry.isFile() || entry.isSymbolicLink()) return unknown('unsafe-file');
      match = path;
    }
  }
  return match ? { path: match } : unknown('missing');
}

// 只解码第一行，即使同一块缓冲区后面的正文含无效字节也不解析。
async function header(file) {
  const bytes = Buffer.alloc(4096);
  const blocks = [];
  let size = 0;
  while (true) {
    const { bytesRead } = await file.read(bytes, 0, bytes.length, null);
    if (!bytesRead) break;
    const block = bytes.subarray(0, bytesRead);
    const end = block.indexOf(10);
    const part = end < 0 ? block : block.subarray(0, end);
    size += part.length;
    if (size > maxHeaderBytes) return null;
    blocks.push(Buffer.from(part));
    if (end >= 0) break;
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(blocks));
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** 只有确认来源的会话才返回 root 或 fork。其余结果不含路径、原始异常或正文。 */
export async function readOrigin(options) {
  const { home, threadId } = options ?? {};
  if (typeof home !== 'string' || !home.trim() || !validId(threadId)) {
    return unknown('invalid-input');
  }
  try {
    const found = await locate(home, threadId);
    if (!found.path) return found;
    const before = await lstat(found.path);
    if (!before.isFile()) return unknown('unsafe-file');
    const file = await open(found.path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    let meta;
    try {
      const after = await file.stat();
      if (!after.isFile() || before.dev !== after.dev || before.ino !== after.ino) {
        return unknown('unsafe-file');
      }
      meta = await header(file);
    } finally {
      await file.close();
    }
    if (meta?.type !== 'session_meta' || meta.payload?.id !== threadId) {
      return unknown('invalid-metadata');
    }
    const parentId = meta.payload.forked_from_id;
    if (parentId == null) return { kind: 'root' };
    if (!validId(parentId) || parentId.toLowerCase() === threadId.toLowerCase()) {
      return unknown('invalid-parent');
    }
    return { kind: 'fork', parentId };
  } catch {
    return unknown('unreadable');
  }
}
