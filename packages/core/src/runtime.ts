import type { Template, TemplateBase } from './types.js';

/** Joins a tagged template invocation into a plain markup string. */
function joinTemplateStrings(strings: TemplateStringsArray, values: unknown[]): string {
  let out = strings[0] ?? '';
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    out += value == null ? '' : String(value);
    out += strings[i + 1] ?? '';
  }
  return out;
}

/** Collects `ref` elements from a fragment into a plain record. */
function collectRefs(fragment: DocumentFragment): Record<string, Element> {
  const refs: Record<string, Element> = {};
  for (const el of fragment.querySelectorAll('[ref]')) {
    const name = el.getAttribute('ref');
    if (name) refs[name] = el;
  }
  return refs;
}

/** Parses markup into a detached `DocumentFragment`. */
function parseFragment(markup: string): DocumentFragment {
  const host = document.createElement('template');
  host.innerHTML = markup;
  return host.content;
}

/** Wraps a fragment into the public template object. */
function materialize(fragment: DocumentFragment): TemplateBase & Record<string, Element> {
  const template = {} as TemplateBase & Record<string, Element>;

  Object.defineProperties(template, {
    fragment: { value: fragment, enumerable: false, configurable: true },
    root: {
      get: () => fragment.firstElementChild,
      enumerable: false,
      configurable: true,
    },
    clone: {
      value() {
        return materialize(fragment.cloneNode(true) as DocumentFragment);
      },
      enumerable: false,
      configurable: true,
      writable: true,
    },
  });

  for (const [name, el] of Object.entries(collectRefs(fragment))) {
    template[name] = el;
  }

  return template;
}

/**
 * Parses an HTML template string and returns an object exposing its `ref`
 * elements as own properties, typed from the literal template string.
 *
 * Supports both call syntax (with precise types) and tagged template syntax
 * (refs typed as `HTMLElement` because TypeScript does not infer literals for
 * tagged template arguments).
 */
export function html<const S extends string>(source: S): Template<S>;
export function html(source: TemplateStringsArray, ...values: unknown[]): Template<string>;
export function html(
  source: string | TemplateStringsArray,
  ...values: unknown[]
): TemplateBase & Record<string, Element> {
  const markup = typeof source === 'string' ? source : joinTemplateStrings(source, values);
  return materialize(parseFragment(markup));
}
