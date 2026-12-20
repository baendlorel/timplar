import {
  ATTR_MARK,
  COMMENT_MARK,
  EVENT_MARK,
  MARK_ATTR,
  MARK_SELECTOR,
  VALUE_START,
} from './marks.js';

export type Part = string | number;

export interface AttrStep {
  el: number;
  name: string;
  index: number;
}

export interface MixedAttrStep {
  el: number;
  name: string;
  parts: Part[];
}

export interface EventStep {
  el: number;
  name: string;
  indices: number[];
}

export type CommentStep =
  | { kind: 'content'; valueIndex: number | undefined }
  | { kind: 'static'; parts: Part[] };

export interface FillPlan {
  /** 根元素本身是否带有动态属性。 */
  rootMarked: boolean;
  attrs: AttrStep[];
  mixedAttrs: MixedAttrStep[];
  events: EventStep[];
  comments: CommentStep[];
}

const VALUE_RE = /\uE000(\d+)\uE000/g;

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && typeof (value as Node).nodeType === 'number';

const isListener = (value: unknown): value is EventListener =>
  typeof value === 'function' ||
  (typeof value === 'object' && value !== null && 'handleEvent' in value);

const isDynamicAttr = (name: string): boolean =>
  name.endsWith(ATTR_MARK) || name.endsWith(EVENT_MARK);

/** 把 `a\uE0000\uE000b` 这样的字符串拆成 ['a', 0, 'b']。 */
const parseParts = (template: string): Part[] => {
  const parts: Part[] = [];
  let last = 0;
  for (const match of template.matchAll(VALUE_RE)) {
    const start = match.index!;
    if (start > last) parts.push(template.slice(last, start));
    parts.push(Number(match[1]));
    last = start + match[0].length;
  }
  if (last < template.length) parts.push(template.slice(last));
  return parts;
};

const deriveEventName = (baseName: string): string =>
  baseName.startsWith('@')
    ? baseName.slice(1)
    : baseName.startsWith('on')
      ? baseName.slice(2)
      : baseName;

/**
 * 解析模板 DOM 一次，得到后续每次填充都需要执行的步骤。
 *
 * 模板 DOM 上只保留 `timplar-mark` 标记和注释占位符，
 * 动态属性在解析阶段就被移除，填充时按 plan 写回。
 */
export function buildPlan(base: HTMLElement, contentIndices: number[]): FillPlan {
  const plan: FillPlan = {
    rootMarked: false,
    attrs: [],
    mixedAttrs: [],
    events: [],
    comments: [],
  };

  const candidates: Element[] = [base, ...base.querySelectorAll('*')];
  let markedCount = 0;

  for (const el of candidates) {
    const dynamicAttrs = Array.from(el.attributes).filter((attr) => isDynamicAttr(attr.name));
    if (dynamicAttrs.length === 0) continue;

    if (el === base) plan.rootMarked = true;
    el.setAttribute(MARK_ATTR, '');
    const elementIndex = markedCount++;

    for (const attr of dynamicAttrs) {
      const { name, value } = attr;
      el.removeAttribute(name);

      if (name.endsWith(EVENT_MARK)) {
        const indices = parseParts(value).filter(
          (part): part is number => typeof part === 'number',
        );
        if (indices.length > 0) {
          plan.events.push({
            el: elementIndex,
            name: deriveEventName(name.slice(0, -EVENT_MARK.length)),
            indices,
          });
        }
        continue;
      }

      const realName = name.slice(0, -ATTR_MARK.length);
      const parts = parseParts(value);
      if (parts.length === 1 && typeof parts[0] === 'number') {
        plan.attrs.push({ el: elementIndex, name: realName, index: parts[0] });
      } else {
        plan.mixedAttrs.push({ el: elementIndex, name: realName, parts });
      }
    }
  }

  const walker = base.ownerDocument.createTreeWalker(base, 0x80);
  let current = walker.nextNode();
  let contentIndex = 0;
  while (current) {
    const comment = current as Comment;
    if (comment.data === COMMENT_MARK) {
      plan.comments.push({ kind: 'content', valueIndex: contentIndices[contentIndex++] });
    } else if (comment.data.includes(VALUE_START)) {
      plan.comments.push({ kind: 'static', parts: parseParts(comment.data) });
    }
    current = walker.nextNode();
  }

  return plan;
}

const resolveParts = (parts: Part[], values: unknown[]): string => {
  let out = '';
  for (const part of parts) {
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
  const marked: Element[] = Array.from(base.querySelectorAll(MARK_SELECTOR));
  if (plan.rootMarked) marked.unshift(base);
  for (const el of marked) {
    el.removeAttribute(MARK_ATTR);
  }

  for (const step of plan.attrs) {
    const value = values[step.index];
    if (value == null || value === false) continue;
    marked[step.el]!.setAttribute(step.name, value === true ? '' : String(value));
  }

  for (const step of plan.mixedAttrs) {
    marked[step.el]!.setAttribute(step.name, resolveParts(step.parts, values));
  }

  for (const step of plan.events) {
    const target = marked[step.el]!;
    for (const index of step.indices) {
      const handler = values[index];
      if (isListener(handler)) {
        target.addEventListener(step.name, handler);
      }
    }
  }

  if (plan.comments.length === 0) return;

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

  for (let i = 0; i < plan.comments.length; i++) {
    const step = plan.comments[i]!;
    const comment = comments[i]!;
    if (step.kind === 'static') {
      comment.data = resolveParts(step.parts, values);
    } else if (step.valueIndex !== undefined) {
      replaceComment(comment, values[step.valueIndex]);
    }
  }
}
