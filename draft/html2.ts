import { JSDOM } from 'jsdom';

const templateCache = new Map<string, HTemplate>();

interface State {
  inAttr: boolean;
  inString: boolean;
}

const stateChange = (state: State, s: string): State => {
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
      }
      continue;
    }

    // 既不在属性区也不在字符串里
    if (ch === '<') {
      state.inAttr = true;
    }
  }

  return state;
};

const dom = new JSDOM(`<ul id="list"><li>a</li><li>b</li></ul>`);
const document = dom.window.document;

const EVENT_REGEX = /@([^@=]+=)$/;
const d = document.createElement('div');

class HTemplate {
  base: HTMLElement;

  constructor(strings: TemplateStringsArray) {
    const state = {
      inAttr: false,
      inString: false,
    };

    const parts: string[] = [];
    console.log(strings, strings.length);
    for (let i = 0; i < strings.length; i++) {
      const s = strings[i];
      parts.push(s);

      stateChange(state, s);

      if (state.inAttr) {
        if (EVENT_REGEX.test(s)) {
          parts[parts.length - 1] = s.replace(EVENT_REGEX, (_, $1) => $1);
          parts.push('"$$timplaron$$"');
        } else {
          parts.push('$$timplar$$');
        }
      } else {
        parts.push('<!--$$timplar$$-->');
      }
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
    // 搜出所有节点
    // 如果是$timplar$，则注入属性
    // 如果是$timplaron$，则绑定事件
    // 如果是注释节点$timplar$，则注入内容
    return base;
  }
}

function create(strings: TemplateStringsArray, ...args: any[]): HTemplate {
  const key = strings.join('\uE000');
  const exist = templateCache.get(key);
  if (exist) {
    return exist;
  }
  return new HTemplate(strings);
}

const testfn = () => 1;
const VVV = 13;
create`<ul id="list" @click=${testfn}><li>${VVV}</li><li>b</li></ul>`;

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
