# timplar

<p align="center">
  <img src="https://github.com/baendlorel/timplar/blob/master/assets/icon.v1.png?raw=true" width="240px" alt="logo" />
</p>

English | [简体中文](README.zh.md)

Type-level typed `ref` extraction for HTML strings. Write a template, destructure its `ref` elements — each gets the exact element type of the tag that carries it.

Zero runtime dependencies. Pure ESM. TypeScript 7+.

## Install

```bash
pnpm add timplar
```

## Quick start

```ts
import { html } from 'timplar';

const { overlay, closer } = html(`
  <div ref="overlay" class="yw-overlay">
    <div class="yw-modal" role="dialog" aria-modal="true">
      <button ref="closer" type="button" class="yw-icon-btn">×</button>
    </div>
  </div>
`);

overlay; // HTMLDivElement
closer; // HTMLButtonElement
```

The types are derived from the literal template string at compile time — no generics to pass, no casts, no `querySelector<...>`:

- `ref="name"` and `ref='name'` are both recognized
- element type is resolved from `HTMLElementTagNameMap` / `SVGElementTagNameMap` / `MathMLElementTagNameMap`, unknown or custom tags fall back to `HTMLElement`
- interpolations (`${cls}`) keep the rest of the template literal, so refs after them still resolve
- `ref=` inside text content or comments is ignored

## API

### `html(source)`

Call form with a literal string gives precise per-ref types. A non-literal string degrades to `Record<string, HTMLElement>`.

```ts
const t = html(`<div ref="box"></div>`);
t.box;      // HTMLDivElement
t.root;     // Element | null — first element in the template
t.fragment; // DocumentFragment — detached parsed template
t.clone();  // deep clone, refs re-collected, same types
```

### `html\`...\``

Tagged template syntax is supported with interpolations, but TypeScript does not infer literal template arguments for tag calls, so refs are typed as `HTMLElement`:

```ts
const cls = 'x';
const t = html`<span ref="label" class="${cls}">hi</span>`;
t.label; // HTMLElement
```

Prefer the call form (`html(\`...\`)`) when you want exact types.

### Types

- `Template<S>` — template object for literal string `S`
- `TemplateBase` — `fragment`, `root`, `clone`
- `RefsOf<S>` — ref map extracted from literal string `S`
- `ElementOfTag<T>` — element type for a tag name

## Notes

- Type extraction is heuristic: for each `ref` attribute the tag name is taken from the closest `<` before it, skipping occurrences that are already inside text content or comments. Normal markup works; pathological strings (e.g. `<` inside an attribute value) may be mis-inferred.
- Duplicate `ref` names intersect their element types.
- The runtime always collects refs via `querySelectorAll('[ref]')` regardless of what the types infer.

## License

MIT
