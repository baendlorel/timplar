const ATTR_MARK = '$timplar$';
const EVENT_MARK = '$timplaron$';
const COMMENT_MARK = '$timplar$';
const VALUE_START = '\uE000';
const VALUE_END = '\uE000';

const templateCache = new Map<string, HTemplate>();

let container: HTMLDivElement | undefined;

const getContainer = (): HTMLDivElement => {
  if (!container) {
    container = document.createElement('div');
  }
  return container;
};

const isSpace = (ch: string): boolean =>
  ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';

const isTagNameEnd = (ch: string): boolean => isSpace(ch) || ch === '/' || ch === '>';

const isAttrNameEnd = (ch: string): boolean => isSpace(ch) || ch === '=' || ch === '>' || ch === '/';

const isUnquotedValueEnd = (ch: string): boolean => isSpace(ch) || ch === '>';

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && typeof (value as Node).nodeType === 'number';

const isListener = (value: unknown): value is EventListener =>
  typeof value === 'function' ||
  (typeof value === 'object' && value !== null && 'handleEvent' in value);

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

class HTemplate {
  readonly base: HTMLElement;

  /** 内容插值对应的 values 下标，按注释节点在模板中的顺序保存。 */
  readonly contentIndices: number[] = [];

  /** 模板里是否含有需要按事件绑定的属性。 */
  readonly hasEvent: boolean = false;

  constructor(strings: TemplateStringsArray) {
    let out = '';
    let mode: Mode = 'content';
    let quote: '"' | "'" | null = null;
    let hasEvent = false;

    let attrName = '';
    let attrNameStart = 0;
    let attrNameEnd = 0;
    let attrValueStart = 0;
    let attrMarked = false;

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
          if (isEvent) hasEvent = true;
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
        this.contentIndices.push(i);
      } else if (current === 'comment') {
        // 静态注释里的插值直接并入注释文本，填充时再替换成实际字符串。
        out += `${VALUE_START}${i}${VALUE_END}`;
      } else {
        throw new Error(`timplar: unsupported interpolation position (${current})`);
      }
    }

    const d = getContainer();
    d.innerHTML = out;
    const base = d.children[0] as HTMLElement | undefined;
    if (!base) {
      throw new Error('timplar: template must contain a root element');
    }
    this.base = base;
    this.hasEvent = hasEvent;
    d.innerHTML = '';
  }

  /**
   * 填充实际值
   */
  fill(values: any[]): HTMLElement {
    const base = this.base.cloneNode(true) as HTMLElement;

    const elements: Element[] = [base, ...base.querySelectorAll('*')];
    for (const el of elements) {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name;
        const isEventAttr = name.endsWith(EVENT_MARK);
        const isValueAttr = !isEventAttr && name.endsWith(ATTR_MARK);
        if (!isEventAttr && !isValueAttr) continue;

        const template = attr.value;
        el.removeAttribute(name);

        if (isEventAttr) {
          const baseName = name.slice(0, -EVENT_MARK.length);
          const eventName =
            baseName.startsWith('@')
              ? baseName.slice(1)
              : baseName.startsWith('on')
                ? baseName.slice(2)
                : baseName;
          const re = /\uE000(\d+)\uE000/g;
          let match: RegExpExecArray | null;
          while ((match = re.exec(template))) {
            const handler = values[Number(match[1])];
            if (isListener(handler)) {
              el.addEventListener(eventName, handler);
            }
          }
          continue;
        }

        const realName = name.slice(0, -ATTR_MARK.length);
        const whole = /^\uE000(\d+)\uE000$/.exec(template);
        if (whole) {
          const value = values[Number(whole[1])];
          if (value == null || value === false) continue;
          if (value === true) {
            el.setAttribute(realName, '');
          } else {
            el.setAttribute(realName, String(value));
          }
          continue;
        }

        const resolved = template.replace(/\uE000(\d+)\uE000/g, (_, rawIndex: string) => {
          const value = values[Number(rawIndex)];
          return value == null ? '' : String(value);
        });
        el.setAttribute(realName, resolved);
      }
    }

    const walker = document.createTreeWalker(base, 0x1 | 0x80);
    const comments: Comment[] = [];
    let current = walker.nextNode();
    while (current) {
      if (current.nodeType === 8) {
        const comment = current as Comment;
        if (comment.data === COMMENT_MARK) {
          comments.push(comment);
        } else if (comment.data.includes(VALUE_START)) {
          comment.data = comment.data.replace(
            /\uE000(\d+)\uE000/g,
            (_, rawIndex: string) => {
              const value = values[Number(rawIndex)];
              return value == null ? '' : String(value);
            },
          );
        }
      }
      current = walker.nextNode();
    }

    for (let k = 0; k < comments.length && k < this.contentIndices.length; k++) {
      const comment = comments[k]!;
      const parent = comment.parentNode;
      if (!parent) continue;

      const value = values[this.contentIndices[k]!];
      if (value == null) {
        parent.removeChild(comment);
      } else if (Array.isArray(value)) {
        const fragment = document.createDocumentFragment();
        for (const item of value) {
          if (isNode(item)) {
            fragment.appendChild(item);
          } else if (item != null) {
            fragment.appendChild(document.createTextNode(String(item)));
          }
        }
        parent.replaceChild(fragment, comment);
      } else if (isNode(value)) {
        parent.replaceChild(value, comment);
      } else {
        parent.replaceChild(document.createTextNode(String(value)), comment);
      }
    }

    return base;
  }
}

function create(strings: TemplateStringsArray): HTemplate {
  const key = strings.join('\uE000');
  const exist = templateCache.get(key);
  if (exist) {
    return exist;
  }
  const template = new HTemplate(strings);
  templateCache.set(key, template);
  return template;
}

/**
 * 类似lit-html，会分析出是否在元素上，在元素上，生成attr节点，在元素内，生成comment节点
 */
export function html2(strings: TemplateStringsArray, ...values: any[]): HTMLElement {
  return create(strings).fill(values);
}
