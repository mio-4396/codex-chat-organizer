#!/usr/bin/env node
import { lstat, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { readOrigin, renderInstructions } from '../src/index.mjs';

const usage = [
  'node bin/organize.mjs render [--config categories.json] [--out rules.md]',
  'node bin/organize.mjs install --dir WORKSPACE [--config categories.json] [--dry-run]',
  'node bin/organize.mjs origin',
  '',
  'render 生成便于审阅的规则。install 只新建 AGENTS.md，按安装时间保护旧会话。',
  'origin 只读当前会话来源，仅在自己的终端中使用。'
].join('\n');

async function run() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === '--help' || command === 'help') {
    console.log(usage);
    return;
  }
  if (command === 'origin' && !args.length) {
    const result = await readOrigin({
      home: process.env.CODEX_HOME || join(homedir(), '.codex'),
      threadId: process.env.CODEX_THREAD_ID
    });
    console.log(JSON.stringify(result));
    if (result.kind === 'unknown') process.exitCode = 2;
    return;
  }
  const install = command === 'install';
  if (!install && command !== 'render') throw new Error(usage);
  const { values } = parseArgs({
    args,
    options: {
      config: { type: 'string' },
      ...(install ? { dir: { type: 'string' }, 'dry-run': { type: 'boolean' } }
        : { out: { type: 'string' } })
    }
  });
  if (install && !values.dir?.trim()) throw new Error('请用 --dir 明确指定已有工作目录');
  const configPath = values.config ?? new URL('../examples/categories.json', import.meta.url);
  const file = await readFile(configPath, 'utf8');
  let config;
  try {
    config = JSON.parse(file.replace(/^\uFEFF/u, ''));
  } catch {
    throw new Error('配置必须是有效的 UTF-8 JSON');
  }
  const rules = renderInstructions(config, { since: install ? Math.floor(Date.now() / 1000) : 0 });
  if ((!install && !values.out) || values['dry-run']) {
    process.stdout.write(rules);
    return;
  }
  if (install) {
    const dir = resolve(values.dir);
    if (!(await lstat(dir)).isDirectory()) throw new Error('请指定真实的工作目录');
    const override = await lstat(join(dir, 'AGENTS.override.md')).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (override) throw new Error('发现 AGENTS.override.md，请先审阅并手动合并规则');
  }
  const output = install ? join(resolve(values.dir), 'AGENTS.md') : resolve(values.out);
  await writeFile(output, rules, { flag: 'wx', encoding: 'utf8' });
  console.log(install ? '已创建 AGENTS.md。请在新会话中验证。' : '已写入规则文件。');
}

run().catch(error => {
  const messages = {
    EEXIST: '目标已存在，已保留原文件。请用 render 先预览，再手动合并。',
    ENOENT: '找不到配置文件或目标目录。',
    EACCES: '无法访问文件或目录。'
  };
  console.error(messages[error.code] ?? error.message);
  process.exitCode = 1;
});
