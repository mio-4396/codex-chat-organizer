import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderInstructions, isDefaultTitle } from '../src/index.mjs';

const cli = fileURLToPath(new URL('../bin/organize.mjs', import.meta.url));
const sample = JSON.parse(await readFile(new URL('../examples/categories.json', import.meta.url)));
const run = (...args) => execFileSync(process.execPath, [cli, ...args], {
  encoding: 'utf8', stdio: 'pipe', env: { ...process.env, CODEX_THREAD_ID: '' }
});

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'sample-rules-'));
  t.after(async () => {
    for (const name of ['AGENTS.md', 'AGENTS.override.md', 'rules.md', 'config.json']) {
      await unlink(join(dir, name)).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
    }
    await rmdir(dir);
  });
  return dir;
}

test('发布示例、命令行和库渲染结果一致', async () => {
  const example = await readFile(new URL('../examples/AGENTS.example.md', import.meta.url), 'utf8');
  assert.equal(run('render'), example);
  assert.equal(renderInstructions(sample), example);
  assert.ok(example.includes(isDefaultTitle.toString()));
  for (const item of sample.categories) assert.ok(example.includes('【' + item.prefix + '】'));
  assert.doesNotMatch(example, /create_sidebar_section|move_thread_to_sidebar_section/);
});

test('安装前可预览，正式写入标记启用时间，二次安装不能覆盖', async t => {
  const dir = await fixture(t);
  const output = join(dir, 'AGENTS.md');
  assert.match(run('install', '--dir', dir, '--dry-run'), /createdAt > \d+/);
  await assert.rejects(readFile(output), { code: 'ENOENT' });
  run('install', '--dir', dir);
  const initial = await readFile(output, 'utf8');
  assert.match(initial, /createdAt > \d+/);
  assert.ok(!initial.includes(dir));
  assert.throws(() => run('install', '--dir', dir), /已存在/);
  assert.equal(await readFile(output, 'utf8'), initial);
});

test('已有覆盖规则时不写入第二份规则', async t => {
  const dir = await fixture(t);
  await writeFile(join(dir, 'AGENTS.override.md'), '原有说明');
  assert.throws(() => run('install', '--dir', dir), /AGENTS\.override/);
  await assert.rejects(readFile(join(dir, 'AGENTS.md')), { code: 'ENOENT' });
});

test('自定义类别与带 BOM 的配置可用，输出也拒绝覆盖', async t => {
  const dir = await fixture(t);
  const config = join(dir, 'config.json');
  const output = join(dir, 'rules.md');
  await writeFile(config, '\uFEFF' + JSON.stringify({
    inbox: '入口', categories: [{ project: '园艺', prefix: '花草', topics: ['育苗'] }]
  }));
  run('render', '--config', config, '--out', output);
  assert.match(await readFile(output, 'utf8'), /园艺 \| 【花草】 \| 育苗/);
  assert.throws(() => run('render', '--config', config, '--out', output), /已存在/);
});

test('拒绝不完整安装参数和非法时间，不回显损坏的配置内容', async t => {
  const dir = await fixture(t);
  assert.throws(() => run('install'), /--dir/);
  assert.throws(() => renderInstructions(sample, { since: -2 }));
  await writeFile(join(dir, 'config.json'), 'private-example-bad-json');
  assert.throws(() => run('render', '--config', join(dir, 'config.json')), e =>
    /UTF-8 JSON/.test(e.stderr) && !e.stderr.includes('private-example'));
});

test('缺少当前 ID 时 origin 安全停止', () => {
  assert.throws(() => run('origin'), e => e.status === 2 && JSON.parse(e.stdout).kind === 'unknown');
});
