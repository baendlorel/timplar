import {
  ATTR_MARK,
  COMMENT_MARK,
  EVENT_MARK,
  MARK_ATTR,
  MARK_SELECTOR,
  VALUE_START,
  isListener,
  isNode,
} from './marks.js';

export type SegmentPart = string | number;

export type AttrStep =
  | { el: number; name: string; kind: 'single'; index: number }
  | { el: number; name: string; kind: 'mixed'; parts: SegmentPart[] };

export interface EventStep {
  el: number;
  name: string;
  indices: number[];
}

export interface ContentStep {
  comment: number;
  valueIndex: number;
}

export interface StaticCommentStep {
  comment: number;
  parts: SegmentPart[];
}

export interface FillPlan {
  /** 根元素本身是否带有动态属性。 */
  rootMarked: boolean;
  attrs: AttrStep[];
  events: EventStep[];
  content: ContentStep[];
  staticComments: StaticCommentStep[];
}

const WHOLE_VALUE_RE = /^\uE000(\d+)\uE000$/;
const VALUE_RE = /\uE000(\d+)\uE000/g;

const parseSegments = (template: string): SegmentPart[] => {
  const parts: SegmentPart[] = [];
  let last = 0;
  VALUE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = VALUE_RE.exec(template))) {
    if (match.index > last) {
      parts.push(template.slice(last, match.index));
    }
    parts.push(Number(match[1]));
    last = match.index + match[0].length;
  }
  if (last < template.length) {
    parts.push(template.slice(last));
  }
  return parts;
};

const collectIndices = (template: string): number[] => {
  const indices: number[] = [];
  VALUE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = VALUE_RE.exec(template))) {
    indices.push(Number(match[1]));
  }
  return indices;
};

const deriveEventName = (baseName: string): string =>
  baseName.startsWith('@')
    ? baseName.slice(1)
    : baseName.startsWith('on')
      ? baseName.slice(2)
      : baseName;

/**
 * 解析模板 DOM 一次，得到后续每次填充都需要执行的步骤。
 * 填充后再也不需要扫描模板属性、正则匹配占位符。
 *
 * 扫描完成后模板 DOM 上只保留 `timplar-mark` 标记属性与注释占位符，
 * 动态属性本身会提前移除，填充时再按 plan 写回。
 */
export function buildPlan(base: HTMLElement, contentIndices: number[]): FillPlan {
  const plan: FillPlan = {
    rootMarked: false,
    attrs: [],
    events: [],
    content: [],
    staticComments: [],
  };

  const candidates: Element[] = [base, ...base.querySelectorAll('*')];
  let markedCount = 0;

  for (const el of candidates) {
    const dynamics: Array<{ name: string; value: string }> = [];
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name;
      if (name.endsWith(ATTR_MARK) || name.endsWith(EVENT_MARK)) {
        dynamics.push({ name, value: attr.value });
      }
    }
    if (dynamics.length === 0) continue;

    const elIndex = markedCount++;
    if (el === base) plan.rootMarked = true;
    el.setAttribute(MARK_ATTR, '');

    for (const { name, value } of dynamics) {
      el.removeAttribute(name);
      const isEvent = name.endsWith(EVENT_MARK);
      if (isEvent) {
        const indices = collectIndices(value);
        if (indices.length > 0) {
          plan.events.push({
            el: elIndex,
            name: deriveEventName(name.slice(0, -EVENT_MARK.length)),
            indices,
          });
        }
        continue;
      }

      const realName = name.slice(0, -ATTR_MARK.length);
      const whole = WHOLE_VALUE_RE.exec(value);
      if (whole) {
        plan.attrs.push({ el: elIndex, name: realName, kind: 'single', index: Number(whole[1]) });
      } else {
        plan.attrs.push({ el: elIndex, name: realName, kind: 'mixed', parts: parseSegments(value) });
      }
    }
  }

  const walker = base.ownerDocument.createTreeWalker(base, 0x80);
  let commentIndex = 0;
  let contentCount = 0;
  let current = walker.nextNode();
  while (current) {
    const comment = current as Comment;
    if (comment.data === COMMENT_MARK) {
      if (contentCount < contentIndices.length) {
        plan.content.push({ comment: commentIndex++, valueIndex: contentIndices[contentCount++]! });
      }
    } else if (comment.data.includes(VALUE_START)) {
      plan.staticComments.push({ comment: commentIndex++, parts: parseSegments(comment.data) });
    }
    current = walker.nextNode();
  }

  return plan;
}

const resolveParts = (parts: SegmentPart[], values: unknown[]): string => {
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    if (typeof part === 'string') {
      out += part;
    } else {
      const value = values[part];
      out += value == null ? '' : String(value);
    }
  }
  return out;
};

const replaceComment = (comment: Comment, value: unknown): void => {
  const parent = comment.parentNode;
  if (!parent) return;

  const doc = comment.ownerDocument ?? document;
  if (value == null) {
    parent.removeChild(comment);
  } else if (Array.isArray(value)) {
    const fragment = doc.createDocumentFragment();
    for (const item of value) {
      if (isNode(item)) {
        fragment.appendChild(item);
      } else if (item != null) {
        fragment.appendChild(doc.createTextNode(String(item)));
      }
    }
    parent.replaceChild(fragment, comment);
  } else if (isNode(value)) {
    parent.replaceChild(value, comment);
  } else {
    parent.replaceChild(doc.createTextNode(String(value)), comment);
  }
};

/** 对已 clone 的模板 DOM 应用 plan，结果即最终元素。 */
export function applyPlan(plan: FillPlan, base: HTMLElement, values: unknown[]): void {
  const marked = base.querySelectorAll(MARK_SELECTOR);
  if (plan.rootMarked) base.removeAttribute(MARK_ATTR);
  for (let i = 0; i < marked.length; i++) {
    marked[i]!.removeAttribute(MARK_ATTR);
  }

  const elementAt = (index: number): Element =>
    plan.rootMarked ? (index === 0 ? base : marked[index - 1]!) : marked[index]!;

  for (let i = 0; i < plan.attrs.length; i++) {
    const step = plan.attrs[i]!;
    const target = elementAt(step.el);
    if (step.kind === 'single') {
      const value = values[step.index];
      if (value == null || value === false) continue;
      target.setAttribute(step.name, value === true ? '' : String(value));
    } else {
      target.setAttribute(step.name, resolveParts(step.parts, values));
    }
  }

  for (let i = 0; i < plan.events.length; i++) {
    const step = plan.events[i]!;
    const target = elementAt(step.el);
    for (let j = 0; j < step.indices.length; j++) {
      const handler = values[step.indices[j]!];
      if (isListener(handler)) {
        target.addEventListener(step.name, handler);
      }
    }
  }

  if (plan.content.length > 0 || plan.staticComments.length > 0) {
    const comments: Comment[] = [];
    const walker = base.ownerDocument.createTreeWalker(base, 0x80);
    let current = walker.nextNode();
    while (current) {
      const data = (current as Comment).data;
      if (data === COMMENT_MARK || data.includes(VALUE_START)) {
        comments.push(current as Comment);
      }
      current = walker.nextNode();
    }

    for (let i = 0; i < plan.staticComments.length; i++) {
      const step = plan.staticComments[i]!;
      const comment = comments[step.comment];
      if (comment) comment.data = resolveParts(step.parts, values);
    }
    for (let i = 0; i < plan.content.length; i++) {
      const step = plan.content[i]!;
      const comment = comments[step.comment];
      if (comment) replaceComment(comment, values[step.valueIndex]);
    }
  }
}
