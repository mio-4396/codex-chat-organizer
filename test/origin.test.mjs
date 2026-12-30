import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { readOrigin } from '../src/origin.mjs';

async function fixture(t, { linked = false } = {}) {
  const base = await realpath(tmpdir());
  const home = await mkdtemp(join(base, 'organizer-origin-'));
  t.after(async () => {
    assert.equal(dirname(await realpath(home)), base);
    assert.ok(basename(home).startsWith('organizer-origin-'));
    await rm(home, { recursive: true, force: true });
  });
  const sessions = join(home, 'sessions');
  if (linked) {
    const storage = join(home, 'storage');
    await mkdir(storage);
    await symlink(storage, sessions, process.platform === 'win32' ? 'junction' : 'dir');
  }
  const dir = join(sessions, '2030', '04', '20');
  await mkdir(dir, { recursive: true });
  const threadId = randomUUID();
  const file = join(dir, 'rollout-example-' + threadId + '.jsonl');
  const meta = (overrides = {}) =>
    JSON.stringify({ type: 'session_meta', payload: { id: threadId, ...overrides } });
  return { home, dir, file, threadId, meta, read: () => readOrigin({ home, threadId }) };
}

test('没有父 ID 或父 ID 为空值时认定为普通会话', async t => {
  const { file, meta, read } = await fixture(t);
  await writeFile(file, meta());
  assert.deepEqual(await read(), { kind: 'root' });
  await writeFile(file, meta({ forked_from_id: null }) + '\r\n');
  assert.deepEqual(await read(), { kind: 'root' });
});

test('允许 sessions 根联接，识别跨缓冲区的首行并忽略后续字节', async t => {
  const { file, meta, read } = await fixture(t, { linked: true });
  const parentId = randomUUID();
  const first = meta({ example: '示例'.repeat(3000), forked_from_id: parentId });
  await writeFile(file, Buffer.concat([Buffer.from('\uFEFF' + first + '\r\n'), Buffer.from([255])]));
  assert.deepEqual(await read(), { kind: 'fork', parentId });
});

test('不采信其他会话、其他事件或首行之后的元数据', async t => {
  const { file, threadId, meta, read } = await fixture(t);
  const event = JSON.stringify({ type: 'message', payload: { id: threadId } });
  for (const first of ['', '{', event, meta({ id: randomUUID() }), 'x'.repeat(1024 * 1024 + 1)]) {
    await writeFile(file, first + '\n' + meta());
    assert.deepEqual(await read(), { kind: 'unknown', reason: 'invalid-metadata' });
  }
});

test('拒绝自引用、无效父 ID 和非法输入', async t => {
  const { file, home, threadId, meta, read } = await fixture(t);
  for (const parent of [threadId, threadId.toUpperCase(), '', 'no-id', 1, [randomUUID()]]) {
    await writeFile(file, meta({ forked_from_id: parent }));
    assert.deepEqual(await read(), { kind: 'unknown', reason: 'invalid-parent' });
  }
  for (const args of [undefined, {}, { home: '', threadId }, { home, threadId: '../*' }]) {
    assert.deepEqual(await readOrigin(args), { kind: 'unknown', reason: 'invalid-input' });
  }
});

test('缺失、重复和压缩记录均不猜测', async t => {
  const { home, file, meta, read } = await fixture(t);
  assert.deepEqual(await read(), { kind: 'unknown', reason: 'missing' });
  await writeFile(file, meta());
  await writeFile(join(home, 'sessions', basename(file)), meta());
  assert.deepEqual(await read(), { kind: 'unknown', reason: 'duplicate' });
  const other = await fixture(t);
  await writeFile(other.file + '.zst', other.meta());
  assert.deepEqual(await other.read(), { kind: 'unknown', reason: 'unsupported-format' });
});

test('不进入 sessions 下指向外部的目录链接', async t => {
  const { home, dir, file, meta, read } = await fixture(t);
  const elsewhere = join(home, 'elsewhere');
  await mkdir(elsewhere);
  await writeFile(join(elsewhere, basename(file)), meta());
  await symlink(elsewhere, join(dir, 'nested'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.deepEqual(await read(), { kind: 'unknown', reason: 'missing' });
});

test('文件系统错误不暴露原始路径', async t => {
  const { home, threadId, file } = await fixture(t);
  await writeFile(file, 'invalid');
  const result = await readOrigin({ home: join(home, 'missing-home'), threadId });
  assert.deepEqual(result, { kind: 'unknown', reason: 'unreadable' });
});

test('无读取权限时不推断来源', {
  skip: process.platform === 'win32' || process.getuid?.() === 0,
}, async t => {
  const { file, meta, read } = await fixture(t);
  await writeFile(file, meta());
  await chmod(file, 0);
  assert.deepEqual(await read(), { kind: 'unknown', reason: 'unreadable' });
});
