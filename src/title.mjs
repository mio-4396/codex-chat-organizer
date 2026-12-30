/**
 * 仅比较已解码的标题与首条用户消息。调用方另行排除分叉、置顶和手动调整。
 * 保持函数自包含，便于嵌入工作区说明。
 */
export function isDefaultTitle(title, firstRequest) {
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
