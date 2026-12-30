import test from 'node:test';
import assert from 'node:assert/strict';
import { isDefaultTitle } from '../src/title.mjs';

const cases = [
  ['完整标题', '准备周报', '准备周报', true],
  ['首尾和连续空白', '  文档  整理 ', '\n文档\t 整理\n', true],
  ['中文省略号', '核对…', '核对表格内容', true],
  ['三个点和空白', '核对 ...', '核对表格内容', true],
  ['无省略号的缩写', '核对表格', '核对表格内容', false],
  ['不是开头', '表格…', '核对表格内容', false],
  ['仅中文省略号', '…', '核对表格内容', false],
  ['仅英文省略号', '...', '核对表格内容', false],
  ['分类前缀优先保留', '【笔记】复盘', '【笔记】复盘', false],
  ['自定义标题', '学习计划', '安排两小时阅读', false],
  ['空白输入', '   ', '\n', false],
  ['缺少标题', undefined, '整理实验数据', false],
  ['缺少首条消息', '整理实验数据', null, false],

  ['引号内的连续分隔符',
    String.raw`"X:\Sample\.notes"占用多大空间`,
    String.raw`"X:\Sample\\.notes"占用多大空间`, true],
  ['带空格的路径与截断标题',
    String.raw`查看 “Y:\Team Docs\Drafts”…`,
    String.raw`查看 “Y:\Team Docs\\Drafts” 目录`, true],
  ['裸路径与多个重复分隔符',
    String.raw`查看 x:\Demo\Drafts\old`,
    String.raw`查看 x:\\Demo\\Drafts\\old`, true],
  ['不反向改写标题', String.raw`X:\a\\b`, String.raw`X:\a\b`, false],
  ['只允许路径分隔符差异',
    String.raw`X:\a\b 摘要`, String.raw`X:\a\\b 清单`, false],
  ['不折叠非路径文本', String.raw`a\b`, String.raw`a\\b`, false],
  ['不折叠三个分隔符', String.raw`X:\a\b`, String.raw`X:\a\\\b`, false],
  ['不处理 UNC', String.raw`\\nas\share\a`, String.raw`\\nas\share\\a`, false],
  ['不处理设备路径', String.raw`\\?\X:\a\b`, String.raw`\\?\X:\a\\b`, false],
  ['不处理 URL 中的路径',
    String.raw`https://example.invalid/X:\a\b`,
    String.raw`https://example.invalid/X:\a\\b`, false],
  ['不处理行内代码', '\x60X:\\a\\b\x60', '\x60X:\\a\\\\b\x60', false],
  ['不处理赋值表达式',
    String.raw`const path = "X:\a\b"`, String.raw`const path = "X:\a\\b"`, false],
  ['不处理正则', String.raw`正则 X:\a\b`, String.raw`正则 X:\a\\b`, false],
];

for (const [label, title, request, expected] of cases) {
  test(label, () => assert.equal(isDefaultTitle(title, request), expected));
}
