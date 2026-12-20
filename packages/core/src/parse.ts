import {
  ATTR_MARK,
  COMMENT_MARK,
  EVENT_MARK,
  VALUE_END,
  VALUE_START,
} from './marks.js';

const isSpace = (ch: string): boolean =>
  ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';

const isTagNameEnd = (ch: string): boolean => isSpace(ch) || ch === '/' || ch === '>';

const isAttrNameEnd = (ch: string): boolean => isSpace(ch) || ch === '=' || ch === '>' || ch === '/';

const isUnquotedValueEnd = (ch: string): boolean => isSpace(ch) || ch === '>';

type Mode =
  | 'content'
  | 'comment'
  | 'declaration'
  | 'tagName'
  | 'closeTag'
  | 'beforeAttrName'
  | 'attrName'
  | 'afterAttrName'
  | 'beforeAttrValue'
  | 'attrValueQuoted'
  | 'attrValueUnquoted';

export interface ParsedTemplate {
  html: string;
  /** 内容插值对应的 values 下标，按注释节点在模板中的顺序保存。 */
  contentIndices: number[];
}

/**
 * 扫描模板字符串，生成带有标记的 HTML。
 *
 * - 含插值的属性会被改写成 `name$timplar$` / `name$timplaron$`
 * - 内容插值会生成 `<!--$timplar$-->` 注释占位
 * - 属性值和注释里的插值会写成 `\uE000{index}\uE000`
 */
export function parseTemplate(strings: TemplateStringsArray): ParsedTemplate {
  let out = '';
  let mode: Mode = 'content';
  let quote: '"' | "'" | null = null;

  let attrName = '';
  let attrNameStart = 0;
  let attrNameEnd = 0;
  let attrValueStart = 0;
  let attrMarked = false;

  const contentIndices: number[] = [];
  const readMode = (): Mode => mode;

  /**
   * 扫描一段静态字符串，同时把需要改写的部分追加到 out。
   * 属性值内的引号和 `>` 需要跨插值片段保持状态，所以不能只看单字符。
   */
  const feed = (s: string): void => {
    let i = 0;
    const n = s.length;

    while (i < n) {
      switch (mode) {
        case 'content': {
          const lt = s.indexOf('<', i);
          if (lt === -1) {
            out += s.slice(i);
            i = n;
            break;
          }

          out += s.slice(i, lt + 1);
          i = lt + 1;
          if (i >= n) break;

          const c = s[i]!;
          if (c === '!') {
            if (s.startsWith('!--', i)) {
              out += '!--';
              i += 3;
              mode = 'comment';
            } else {
              out += '!';
              i++;
              mode = 'declaration';
            }
          } else if (c === '?') {
            out += '?';
            i++;
            mode = 'declaration';
          } else if (c === '/') {
            out += '/';
            i++;
            mode = 'closeTag';
          } else if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')) {
            mode = 'tagName';
          }
          // 其他字符：这个 `<` 只是普通文本，继续保持 content 状态。
          break;
        }

        case 'comment': {
          const end = s.indexOf('-->', i);
          if (end === -1) {
            out += s.slice(i);
            i = n;
          } else {
            out += s.slice(i, end + 3);
            i = end + 3;
            mode = 'content';
          }
          break;
        }

        case 'declaration':
        case 'closeTag': {
          const gt = s.indexOf('>', i);
          if (gt === -1) {
            out += s.slice(i);
            i = n;
          } else {
            out += s.slice(i, gt + 1);
            i = gt + 1;
            mode = 'content';
          }
          break;
        }

        case 'tagName': {
          let j = i;
          while (j < n && !isTagNameEnd(s[j]!)) j++;
          out += s.slice(i, j);
          i = j;
          if (i >= n) break;

          const c = s[i]!;
          out += c;
          i++;
          if (c === '>') {
            mode = 'content';
          } else if (c === '/') {
            mode = 'beforeAttrName';
          } else {
            mode = 'beforeAttrName';
          }
          break;
        }

        case 'beforeAttrName': {
          let j = i;
          while (j < n && isSpace(s[j]!)) j++;
          out += s.slice(i, j);
          i = j;
          if (i >= n) break;

          const c = s[i]!;
          if (c === '>') {
            out += c;
            i++;
            mode = 'content';
            break;
          }
          if (c === '/') {
            out += c;
            i++;
            break;
          }

          attrName = '';
          attrNameStart = out.length;
          attrNameEnd = out.length;
          attrMarked = false;
          mode = 'attrName';
          break;
        }

        case 'attrName': {
          let j = i;
          while (j < n && !isAttrNameEnd(s[j]!)) j++;
          const part = s.slice(i, j);
          out += part;
          attrName += part;
          i = j;
          attrNameEnd = out.length;
          if (i >= n) break;

          const c = s[i]!;
          out += c;
          i++;
          if (c === '=') {
            mode = 'beforeAttrValue';
          } else if (c === '>') {
            mode = 'content';
          } else if (c === '/') {
            mode = 'beforeAttrName';
          } else {
            mode = 'afterAttrName';
          }
          break;
        }

        case 'afterAttrName': {
          let j = i;
          while (j < n && isSpace(s[j]!)) j++;
          out += s.slice(i, j);
          i = j;
          if (i >= n) break;

          const c = s[i]!;
          if (c === '=') {
            out += c;
            i++;
            mode = 'beforeAttrValue';
            break;
          }
          if (c === '>') {
            out += c;
            i++;
            mode = 'content';
            break;
          }
          if (c === '/') {
            out += c;
            i++;
            mode = 'beforeAttrName';
            break;
          }

          attrName = '';
          attrNameStart = out.length;
          attrNameEnd = out.length;
          attrMarked = false;
          mode = 'attrName';
          break;
        }

        case 'beforeAttrValue': {
          let j = i;
          while (j < n && isSpace(s[j]!)) j++;
          out += s.slice(i, j);
          i = j;
          if (i >= n) break;

          const c = s[i]!;
          if (c === '"' || c === "'") {
            out += c;
            i++;
            quote = c;
            attrValueStart = out.length;
            mode = 'attrValueQuoted';
          } else if (c === '>') {
            out += c;
            i++;
            mode = 'content';
          } else {
            attrValueStart = out.length;
            mode = 'attrValueUnquoted';
          }
          break;
        }

        case 'attrValueQuoted': {
          const q = quote ?? '"';
          const end = s.indexOf(q, i);
          if (end === -1) {
            out += s.slice(i);
            i = n;
          } else {
            out += s.slice(i, end + 1);
            i = end + 1;
            quote = null;
            mode = 'beforeAttrName';
          }
          break;
        }

        case 'attrValueUnquoted': {
          let j = i;
          while (j < n && !isUnquotedValueEnd(s[j]!)) j++;
          out += s.slice(i, j);
          i = j;
          if (i >= n) break;

          const c = s[i]!;
          out += c;
          i++;
          if (c === '>') {
            mode = 'content';
          } else {
            mode = 'beforeAttrName';
          }
          break;
        }
      }
    }
  };

  for (let i = 0; i < strings.length; i++) {
    feed(strings[i]!);

    // 最后一个静态片段之后没有插值。
    if (i === strings.length - 1) break;

    const current: Mode = readMode();
    if (current === 'attrValueQuoted' || current === 'attrValueUnquoted' || current === 'beforeAttrValue') {
      if (!attrName) {
        throw new Error('timplar: interpolation is not inside a named attribute');
      }

      if (!attrMarked) {
        // 属性名以 @ 开头（如 `@click`），或者属性值以 @ 开头（如 `onclick="@${handler}" `），
        // 都按该属性名的事件绑定处理。
        const valueStartsWithAt =
          (current === 'attrValueQuoted' || current === 'attrValueUnquoted') &&
          out[attrValueStart] === '@';
        const isEvent = attrName.startsWith('@') || valueStartsWithAt;
        const realName = attrName;
        const markedName = realName + (isEvent ? EVENT_MARK : ATTR_MARK);
        const delta = markedName.length - (attrNameEnd - attrNameStart);
        out = out.slice(0, attrNameStart) + markedName + out.slice(attrNameEnd);
        attrNameEnd = attrNameStart + markedName.length;
        if (attrValueStart >= attrNameEnd - markedName.length) {
          attrValueStart += delta;
        }
        attrMarked = true;

        if (valueStartsWithAt) {
          // 去掉作为事件标记的 @。
          out = out.slice(0, attrValueStart) + out.slice(attrValueStart + 1);
        }
      }

      out += `${VALUE_START}${i}${VALUE_END}`;
      if (current === 'beforeAttrValue') {
        mode = 'attrValueUnquoted';
      }
    } else if (current === 'content') {
      out += `<!--${COMMENT_MARK}-->`;
      contentIndices.push(i);
    } else if (current === 'comment') {
      // 静态注释里的插值直接并入注释文本，填充时再替换成实际字符串。
      out += `${VALUE_START}${i}${VALUE_END}`;
    } else {
      throw new Error(`timplar: unsupported interpolation position (${current})`);
    }
  }

  return { html: out, contentIndices };
}
