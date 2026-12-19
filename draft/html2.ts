import { JSDOM } from 'jsdom';

const templateCache = new Map<string, HTemplate>();

const enum Mark {
  AttrSelector = '[timplar-mark]',
  Attr = 'timplar-mark',
  AttrValue = '$$timplar$$',
  AttrValueLen = 11,
  Event = '$$timplaron$$',
  EventLen = 13,
  Comment = 'timplar',
  CommentSelector = `meta[timplar]`,
}

interface State {
  inAttr: boolean;
  inString: boolean;
  tagIndex: number;
}

const stateChange = (state: State, s: string, partIndex: number): State => {
  // 判定这一段字符串是否会导致place状态发生变化,假设属性字符串里不会出现尖括号
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];

    if (state.inString) {
      // 在字符串里：只关心结束的双引号
      if (ch === '"') {
        state.inString = false;
      }
      continue;
    }

    if (state.inAttr) {
      // 在属性区，不在字符串里
      if (ch === '"') {
        state.inString = true;
      } else if (ch === '>') {
        state.inAttr = false;
        state.tagIndex = -1;
      }
      continue;
    }

    // 既不在属性区也不在字符串里
    if (ch === '<') {
      state.inAttr = true;
      state.tagIndex = partIndex;
    }
  }

  return state;
};

const markTag = (parts: any[], index: number) => {
  if (parts[index].includes(Mark.Attr)) {
    return;
  }
  parts[index] = parts[index].replace(/<(\w+)/, `<$1 ${Mark.Attr}`);
};

const dom = new JSDOM(`<ul id="list" asd-a="34" asd-a ><li>a</li><li>b</li></ul>`);
const document = dom.window.document;
console.log(dom.window.document.body.innerHTML);

const EVENT_REGEX = /@([^@=\s]+=)$/;
const d = document.createElement('div');

class HTemplate {
  base: HTMLElement;

  constructor(strings: TemplateStringsArray) {
    const state = {
      inAttr: false,
      inString: false,
      tagIndex: -1,
    };

    const parts: string[] = [];
    let slotIndex = 0;

    for (let i = 0; i < strings.length; i++) {
      const s = strings[i];
      parts.push(s);

      stateChange(state, s, parts.length - 1);

      if (state.inAttr) {
        if (EVENT_REGEX.test(s)) {
          // 这样一来，会变的元素就有了标记
          parts[parts.length - 1] = s.replace(EVENT_REGEX, `$1`);
          parts.push(Mark.Event + slotIndex);
        } else {
          parts.push(Mark.AttrValue + slotIndex);
        }
        markTag(parts, state.tagIndex);
      } else {
        parts.push(`<meta ${Mark.Comment}="${slotIndex}">`);
      }
      slotIndex++;
    }
    d.innerHTML = parts.join('');
    this.base = d.children[0] as HTMLElement;
    d.innerHTML = '';
    console.log(this.base, this.base.outerHTML);
  }

  /**
   * 填充实际值
   */
  fill(values: any[]): HTMLElement {
    const base = this.base.cloneNode(true) as HTMLElement;

    // 改attr和绑定事件的
    const elements = base.querySelectorAll(Mark.AttrSelector);
    console.log('elements', elements.length);
    for (let i = 0; i < elements.length; i++) {
      const e = elements[i];
      for (let j = 0; j < e.attributes.length; j++) {
        const a = e.attributes[j];
        console.log('a', e.tagName, a.name);
        if (a.value.startsWith(Mark.AttrValue)) {
          a.value = values[a.value.slice(Mark.AttrValueLen) as any];
          e.attributes.removeNamedItem(a.name);
        } else if (a.value.startsWith(Mark.Event)) {
          console.log('注册', a.name, values[a.value.slice(Mark.EventLen) as any]);
          e.addEventListener(a.name, values[a.value.slice(Mark.EventLen) as any]);
          e.attributes.removeNamedItem(a.name);
        }
      }
    }

    // 改comment节点的
    const comments = base.querySelectorAll(Mark.CommentSelector);
    for (let i = 0; i < comments.length; i++) {
      const c = comments[i];
      const v = values[c.getAttribute(Mark.Comment) as any];

      if (typeof v === 'string') {
        c.replaceWith(document.createTextNode(v));
      } else {
        c.replaceWith(v);
      }
    }

    return base;
  }
}

function create(strings: TemplateStringsArray, ...args: any[]): HTMLElement {
  const key = strings.join('\uE000');
  const exist = templateCache.get(key);
  if (exist) {
    return exist.fill(args);
  }
  return new HTemplate(strings).fill(args);
}

const testfn = () => 1;
const VVV = 13;
const e = create`<ul id="list" @click=${testfn}><li>${VVV}</li><li>b</li></ul>`;
console.log(e.outerHTML);

/**
 * 类似lit-html，会分析出是否在元素上，在元素上，生成attr节点，在元素内，生成comment节点
 */
export function html2(strings: TemplateStringsArray, ...values: any[]): string {
  const arr = new Array(strings.length + values.length);
  for (let i = 0, j = 0; i < strings.length; i++) {
    arr[j] = strings[i];
    j++;
    if (i < values.length) {
      arr[j] = values[i];
      j++;
    }
  }
  return arr.join('');
}
