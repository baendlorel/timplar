import { JSDOM } from 'jsdom';

interface FillStep {
  attr: Array<{ index: number; name: string; valueIndex: string }>;
  event: Array<{ index: number; name: string; valueIndex: string }>;
  comment: Array<{ index: number; valueIndex: string }>;
}

const tpCache = new Map<string, HTemplate>();
const fillStepCache = new Map<string, FillStep>();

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

const EVENT_REGEX = /@([^@=\s]+=)$/;

class HTemplate {
  readonly tp: HTMLTemplateElement;
  readonly key: string;

  constructor(strings: TemplateStringsArray, key: string) {
    const d = document.createElement('template');
    this.tp = d;
    this.key = key;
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
  }

  fill2(values: any[]): HTMLElement {
    const base = this.tp.content.cloneNode(true) as HTMLElement;

    // 改attr和绑定事件的
    const elements = base.querySelectorAll(Mark.AttrSelector);
    // 改comment节点的
    const comments = base.querySelectorAll(Mark.CommentSelector);

    for (let i = 0; i < elements.length; i++) {
      const e = elements[i];
      e.removeAttribute(Mark.Attr);
      const attrs = Array.from(e.attributes);
      for (let j = 0; j < attrs.length; j++) {
        const a = attrs[j];
        if (a.value.startsWith(Mark.AttrValue)) {
          a.value = values[a.value.slice(Mark.AttrValueLen) as any];
        } else if (a.value.startsWith(Mark.Event)) {
          e.addEventListener(a.name, values[a.value.slice(Mark.EventLen) as any]);
          e.removeAttribute(a.name);
        }
      }
    }

    // 改comment节点的
    for (let i = 0; i < comments.length; i++) {
      const c = comments[i];
      const v = values[c.getAttribute(Mark.Comment) as any];

      if (typeof v === 'string') {
        c.replaceWith(document.createTextNode(v));
      } else {
        c.replaceWith(v);
      }
    }

    return base.children[0] as HTMLElement;
  }

  /**
   * 填充实际值
   */
  fill(values: any[]): HTMLElement {
    const base = this.tp.content.cloneNode(true) as HTMLElement;

    // 改attr和绑定事件的
    const elements = base.querySelectorAll(Mark.AttrSelector);
    // 改comment节点的
    const comments = base.querySelectorAll(Mark.CommentSelector);

    for (let i = 0; i < elements.length; i++) {
      elements[i].removeAttribute(Mark.Attr);
    }

    const existStep = fillStepCache.get(this.key);
    if (existStep) {
      for (let i = 0; i < existStep.attr.length; i++) {
        const step = existStep.attr[i];
        const element = elements[step.index];
        element.setAttribute(step.name, values[step.valueIndex as any]);
      }
      for (let i = 0; i < existStep.event.length; i++) {
        const step = existStep.event[i];
        const element = elements[step.index];
        element.addEventListener(step.name, values[step.valueIndex as any]);
        element.removeAttribute(step.name);
      }
      for (let i = 0; i < existStep.comment.length; i++) {
        const step = existStep.comment[i];
        const comment = comments[step.index];
        const v = values[step.valueIndex as any];
        if (typeof v === 'string') {
          comment.replaceWith(document.createTextNode(v));
        } else {
          comment.replaceWith(v);
        }
      }

      return base.children[0] as HTMLElement;
    }

    const steps: FillStep = { attr: [], event: [], comment: [] };
    fillStepCache.set(this.key, steps);

    for (let i = 0; i < elements.length; i++) {
      const e = elements[i];
      const attrs = Array.from(e.attributes);
      for (let j = 0; j < attrs.length; j++) {
        const a = attrs[j];
        if (a.value.startsWith(Mark.AttrValue)) {
          const valueIndex = a.value.slice(Mark.AttrValueLen);
          a.value = values[valueIndex as any];
          steps.attr.push({ index: i, name: a.name, valueIndex });
        } else if (a.value.startsWith(Mark.Event)) {
          const valueIndex = a.value.slice(Mark.EventLen);
          e.addEventListener(a.name, values[valueIndex as any]);
          e.removeAttribute(a.name);
          steps.event.push({ index: i, name: a.name, valueIndex });
        }
      }
    }

    // 改comment节点的
    for (let i = 0; i < comments.length; i++) {
      const c = comments[i];
      const valueIndex = c.getAttribute(Mark.Comment) as any;
      const v = values[valueIndex];

      if (typeof v === 'string') {
        c.replaceWith(document.createTextNode(v));
      } else {
        c.replaceWith(v);
      }
      steps.comment.push({ index: i, valueIndex });
    }

    return base.children[0] as HTMLElement;
  }
}

function create(strings: TemplateStringsArray, ...args: any[]): HTMLElement {
  const key = strings.join('\uE000');
  const exist = tpCache.get(key);
  if (exist) {
    return exist.fill(args);
  }
  const tp = new HTemplate(strings, key);
  tpCache.set(key, tp);
  return tp.fill(args);
}

declare global {
  interface Element {
    timplarCollect<
      T extends Record<string, HTMLElement | SVGElement | MathMLElement> = Record<
        string,
        HTMLElement
      >,
    >(): T;
  }
}

Element.prototype.timplarCollect = function <
  T extends Record<string, HTMLElement | SVGElement | MathMLElement> = Record<string, HTMLElement>,
>(): T {
  const refs = {} as Record<string, HTMLElement>;
  this.querySelectorAll('[ref]').forEach((el) => {
    refs[el.getAttribute('ref')!] = el as HTMLElement;
  });
  return refs as T;
};

const testfn = () => 1;
const VVV = 13;
const AAA = 23;
const e = create`<ul id="list" @click=${testfn}><li dfa="${AAA}">${VVV}</li><li>b</li></ul>`;
console.log(e.outerHTML);
