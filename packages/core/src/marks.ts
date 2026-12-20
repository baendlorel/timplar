export const ATTR_MARK = '$timplar$';
export const EVENT_MARK = '$timplaron$';
export const COMMENT_MARK = '$timplar$';
export const VALUE_START = '\uE000';
export const VALUE_END = '\uE000';

/** 元素上是否带有需要按 plan 填充的动态属性，使用时会被移除。 */
export const MARK_ATTR = 'timplar-mark';
export const MARK_SELECTOR = `[${MARK_ATTR}]`;

export const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && typeof (value as Node).nodeType === 'number';

export const isListener = (value: unknown): value is EventListener =>
  typeof value === 'function' ||
  (typeof value === 'object' && value !== null && 'handleEvent' in value);
