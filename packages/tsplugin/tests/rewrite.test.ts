import { describe, expect, it } from 'vitest';
import { rewriteTaggedHtml } from '../src/rewrite.js';

describe('rewriteTaggedHtml', () => {
  it('rewrites a tagged html template into a helper call', () => {
    const source = `import { html } from 'timplar';
const { x } = html\`<div ref="x"></div>\`;
`;
    const result = rewriteTaggedHtml(source);
    expect(result.changed).toBe(true);
    expect(result.sites).toBe(1);
    expect(result.text.slice(0, source.length)).not.toContain('html`');
    expect(result.text.slice(0, source.length)).toContain('(`<div ref="x"></div>`)');
    expect(result.text).toContain("import { html as ");
    // Original length is preserved up to the appended import.
    expect(result.text.startsWith(source.slice(0, source.indexOf('html`')))).toBe(true);
  });

  it('only rewrites files importing html from timplar', () => {
    const source = `const { x } = html\`<div ref="x"></div>\`;\n`;
    const result = rewriteTaggedHtml(source);
    expect(result.changed).toBe(false);
    expect(result.text).toBe(source);
  });

  it('ignores comments and strings containing html`...`', () => {
    const source = `import { html } from 'timplar';
// html\`<div ref="commented"></div>\`
const s = "html\\\`<div ref=\\"str\\"></div>\\\`";
const { x } = html\`<div ref="x"></div>\`;
`;
    const result = rewriteTaggedHtml(source);
    expect(result.sites).toBe(1);
    expect(result.text).toContain('// html`<div ref="commented"></div>`');
    expect(result.text).toContain('const s = "html\\`<div ref=\\"str\\"></div>\\`";');
  });

  it('does not rewrite member access like obj.html`...`', () => {
    const source = `import { html } from 'timplar';
const obj = { html };
const x = obj.html\`<div ref="x"></div>\`;
`;
    const result = rewriteTaggedHtml(source);
    expect(result.changed).toBe(false);
  });

  it('handles templates with interpolations', () => {
    const source = `import { html } from 'timplar';
const cls = 'x';
const { label } = html\`<span ref="label" class="\${cls}">hi</span>\`;
`;
    const result = rewriteTaggedHtml(source);
    expect(result.changed).toBe(true);
    expect(result.sites).toBe(1);
    expect(result.text).toContain('(`<span ref="label" class="${cls}">hi</span>`)');
  });

  it('handles templates followed by newline without changing offsets', () => {
    const source = `import { html } from 'timplar';
const { x } = html\`<div ref="x"></div>\`
export { x };
`;
    const result = rewriteTaggedHtml(source);
    expect(result.changed).toBe(true);
    expect(result.text.slice(0, source.length)).toContain('(`<div ref="x"></div>`)');
    expect(result.text.slice(0, source.length).length).toBe(source.length);
  });

  it('rewrites multiple sites in one file', () => {
    const source = `import { html } from 'timplar';
const a = html\`<div ref="a"></div>\`;
const b = html\`<button ref="b"></button>\`;
`;
    const result = rewriteTaggedHtml(source);
    expect(result.sites).toBe(2);
    expect(result.text.slice(0, source.length)).toContain('(`<div ref="a"></div>`)');
    expect(result.text.slice(0, source.length)).toContain('(`<button ref="b"></button>`)');
  });
});
