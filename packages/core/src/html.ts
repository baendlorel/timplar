import { parseTemplate } from './parse.js';
import { applyPlan, buildPlan, type FillPlan } from './plan.js';

const templateCache = new Map<string, HTemplate>();

class HTemplate {
  /** 模板根元素，保留 `$timplar$` 标记属性和注释占位符，等待每次 clone 后按 plan 填充。 */
  readonly base: HTMLElement;

  /** 内容插值对应的 values 下标，按注释节点在模板中的顺序保存。 */
  readonly contentIndices: number[];

  /** 预先解析好的填充步骤，每次填充直接复用。 */
  readonly plan: FillPlan;

  /** 模板里是否含有需要按事件绑定的属性。 */
  readonly hasEvent: boolean;

  constructor(strings: TemplateStringsArray) {
    const { html, contentIndices } = parseTemplate(strings);

    const tp = document.createElement('template');
    tp.innerHTML = html;
    const base = tp.content.children[0] as HTMLElement | undefined;
    if (!base) {
      throw new Error('timplar: template must contain a root element');
    }

    this.base = base;
    this.contentIndices = contentIndices;
    this.plan = buildPlan(base, contentIndices);
    this.hasEvent = this.plan.events.length > 0;
  }

  /**
   * 填充实际值
   */
  fill(values: any[]): HTMLElement {
    const base = this.base.cloneNode(true) as HTMLElement;
    applyPlan(this.plan, base, values);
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
