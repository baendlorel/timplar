const templateCache = new Map<string, HTemplate>();

const placeChanged = (s: string): boolean => {
  // TODO 判定这一段字符串是否会导致place状态发生变化
  return true;
};

const d = document.createElement('div');

class HTemplate {
  base: HTMLElement;

  constructor(strings: TemplateStringsArray) {
    let inAttr = false;

    for (let i = 0; i < strings.length; i++) {
      const s = strings[i];

      // 根据s直接查看place是否会发生变化，place只有两个状态，非此即彼，只要变化就是变
      inAttr = placeChanged(s) ? !inAttr : inAttr;

      if (inAttr) {
        // 标记属性为"属性名+$timplar$"，如果是绑定事件的，则叫"属性名+$timplaron$"
        // 如果属性里的属性值是@开头，按照绑定这个属性名字的事件来算
      } else {
        // 加入注释节点$timplar$
      }
    }
    d.innerHTML = '调整好的模板字符串';
    this.base = d.children[0] as HTMLElement;
    d.innerHTML = '';
  }

  /**
   * 填充实际值
   */
  fill(values: any[]): HTMLElement {
    const base = this.base.cloneNode(true);
    // 搜出所有节点
    // 如果是$timplar$，则注入属性
    // 如果是$timplaron$，则绑定事件
    // 如果是注释节点$timplar$，则注入内容
    return base;
  }
}

function create(strings: TemplateStringsArray): HTemplate {
  const key = strings.join('\uE000');
  const exist = templateCache.get(key);
  if (exist) {
    return exist;
  }
  return new HTemplate(strings);
}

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
