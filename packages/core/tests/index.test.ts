import { JSDOM } from 'jsdom';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Template } from '../src/index.js';

type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2
  ? true
  : false;

const __global = globalThis as unknown as Record<string, unknown>;
let dom: JSDOM;
let saved: Record<string, unknown> = {};

beforeAll(() => {
  dom = new JSDOM('<!doctype html><html><body></body></html>');
  saved = {
    window: __global.window,
    document: __global.document,
    DocumentFragment: __global.DocumentFragment,
    Element: __global.Element,
  };
  __global.window = dom.window;
  __global.document = dom.window.document;
  __global.DocumentFragment = dom.window.DocumentFragment;
  __global.Element = dom.window.Element;
});

afterAll(() => {
  for (const key of Object.keys(saved)) {
    if (saved[key] === undefined) delete __global[key];
    else __global[key] = saved[key];
  }
  dom.window.close();
});

describe('runtime', () => {
  it('exposes refs as own properties', async () => {
    const { html } = await import('../src/index.js');
    const t = html(`<div ref="overlay" class="yw-overlay"><button ref="closer">×</button></div>`);
    expect(t.overlay).toBeInstanceOf(dom.window.HTMLDivElement);
    expect(t.closer).toBeInstanceOf(dom.window.HTMLButtonElement);
    expect((t.overlay as HTMLDivElement).className).toBe('yw-overlay');
    expect(t.root).toBe(t.overlay);
    expect(t.fragment.querySelectorAll('[ref]')).toHaveLength(2);
  });

  it('supports tagged template syntax', async () => {
    const { html } = await import('../src/index.js');
    const cls = 'x';
    const t = html`<span ref="label" class="${cls}">hi</span>`;
    expect((t.label as HTMLSpanElement).textContent).toBe('hi');
    expect((t.label as HTMLSpanElement).className).toBe('x');
  });

  it('ignores refs in text nodes and comments', async () => {
    const { html } = await import('../src/index.js');
    const t = html(`<div>hello ref="nope"</div><!-- ref="comment" --><span ref="real"></span>`);
    expect('nope' in t).toBe(false);
    expect('comment' in t).toBe(false);
    expect(t.real).toBeInstanceOf(dom.window.HTMLSpanElement);
  });

  it('clones the template with freshly collected refs', async () => {
    const { html } = await import('../src/index.js');
    const t = html(`<div ref="box"></div>`);
    const c = t.clone();
    expect(c.box).not.toBe(t.box);
    expect(c.fragment).not.toBe(t.fragment);
    expect(c.box).toBeInstanceOf(dom.window.HTMLDivElement);
  });

  it('runtime refs exist even when types degrade for non-literal strings', async () => {
    const { html } = await import('../src/index.js');
    const markup = `<p ref="p"></p>`;
    const t = html(markup);
    expect(t.p).toBeInstanceOf(dom.window.HTMLParagraphElement);
  });
});

describe('html2', () => {
  it('fills attributes, events and content from a tagged template', async () => {
    const { html2 } = await import('../src/index.js');
    const cls = 'active';
    const label = 'hello';
    const clicks: unknown[] = [];
    const handler = (e: Event) => clicks.push(e);

    const el = html2`<button class="btn ${cls}" data-label="${label}" @click="${handler}">${label}</button>`;
    expect(el.tagName).toBe('BUTTON');
    expect(el.getAttribute('class')).toBe('btn active');
    expect(el.getAttribute('data-label')).toBe('hello');
    expect(el.textContent).toBe('hello');

    el.dispatchEvent(new dom.window.Event('click'));
    expect(clicks).toHaveLength(1);
  });

  it('treats an @-prefixed attr value as an event binding', async () => {
    const { html2 } = await import('../src/index.js');
    let fired = 0;
    const onInput = () => fired++;
    const el = html2`<input onclick="@${onInput}" value="x" />`;
    el.dispatchEvent(new dom.window.Event('click'));
    expect(fired).toBe(1);
    expect((el as HTMLInputElement).getAttribute('onclick')).toBeNull();
    expect((el as HTMLInputElement).getAttribute('value')).toBe('x');
  });

  it('injects node and array values into elements', async () => {
    const { html2 } = await import('../src/index.js');
    const child = dom.window.document.createElement('span');
    child.textContent = 'child';
    const list = ['a', dom.window.document.createTextNode('b')];
    const el = html2`<div><p>${child}</p><ul>${list}</ul></div>`;
    expect(el.firstElementChild!.firstElementChild).toBe(child);
    expect(el.querySelectorAll('ul')[0]!.textContent).toBe('ab');
  });

  it('reuses cached templates and clones fresh DOM per fill', async () => {
    const { html2 } = await import('../src/index.js');
    const render = (v: string) => html2`<div id="x">${v}</div>`;
    const a = render('one');
    const b = render('two');
    expect(a).not.toBe(b);
    expect(a.textContent).toBe('one');
    expect(b.textContent).toBe('two');
  });

  it('handles static content with > inside attributes and comments', async () => {
    const { html2 } = await import('../src/index.js');
    const el = html2`<div data-x="a > ${'b'}"><!-- ${'ignored'} --><span>${'ok'}</span></div>`;
    expect(el.getAttribute('data-x')).toBe('a > b');
    expect(el.querySelector('span')!.textContent).toBe('ok');
  });

  it('leaves no template markers or placeholder attributes in the output', async () => {
    const { html2 } = await import('../src/index.js');
    const render = (id: string) =>
      html2`<ul data-kind="list"><li data-id="${id}" @click=${() => {}}>${id}</li></ul>`;

    for (const el of [render('first'), render('second')]) {
      expect(el.outerHTML).not.toContain('timplar');
      expect(el.outerHTML).not.toContain('$$');
      expect(el.querySelectorAll('meta')).toHaveLength(0);
      expect(el.querySelector('li')!.getAttribute('data-id')).toBeTruthy();
      expect(el.querySelector('li')!.hasAttribute('click')).toBe(false);
    }
  });

  it('reuses the cached fill plan on repeated renders', async () => {
    const { html2 } = await import('../src/index.js');
    const render = (id: string, text: string, onClick: () => void) =>
      html2`<div class="card ${id}"><button data-id="${id}" @click=${onClick}>${text}</button></div>`;

    let hotClicks = 0;
    const coldEl = render('a', 'one', () => {});
    const hotEl1 = render('b', 'two', () => hotClicks++);
    const hotEl2 = render('c', 'three', () => hotClicks++);

    expect(coldEl.className).toBe('card a');
    expect(hotEl1.className).toBe('card b');
    expect(hotEl2.className).toBe('card c');
    expect(hotEl1.querySelector('button')!.getAttribute('data-id')).toBe('b');
    expect(hotEl2.querySelector('button')!.getAttribute('data-id')).toBe('c');
    expect(hotEl1.querySelector('button')!.textContent).toBe('two');
    expect(hotEl2.querySelector('button')!.textContent).toBe('three');

    hotEl1.querySelector('button')!.dispatchEvent(new dom.window.Event('click'));
    hotEl2.querySelector('button')!.dispatchEvent(new dom.window.Event('click'));
    expect(hotClicks).toBe(2);
    expect(hotEl1.outerHTML).not.toContain('timplar-mark');
  });

  it('supports boolean, nullish and array values the same way on cold and hot paths', async () => {
    const { html2 } = await import('../src/index.js');
    const render = (disabled: boolean, hidden: boolean, items: string[]) =>
      html2`<div data-on=${disabled} data-off=${hidden}><p>${items}</p></div>`;

    for (let i = 0; i < 2; i++) {
      const el = render(true, false, ['a', 'b']);
      expect(el.getAttribute('data-on')).toBe('');
      expect(el.getAttribute('data-off')).toBeNull();
      expect(el.querySelector('p')!.textContent).toBe('ab');
    }
  });
});

describe('types (compile-time)', () => {
  it('infers element types from literal templates', async () => {
    const { html } = await import('../src/index.js');

    const t = html(`
      <div ref="overlay" class="yw-overlay">
        <div class="yw-modal" role="dialog" aria-modal="true">
          <div class="yw-modal__header">
            <h2 class="yw-modal__title"></h2>
            <button ref="closer" type="button" class="yw-icon-btn" aria-label="关闭">×</button>
          </div>
          <div class="yw-modal__body"></div>
        </div>
      </div>
    `);

    const c1: Equal<typeof t.overlay, HTMLDivElement> = true;
    const c2: Equal<typeof t.closer, HTMLButtonElement> = true;
    expect(c1 && c2).toBe(true);

    const { overlay, closer } = t;
    expect(overlay).toBeInstanceOf(dom.window.HTMLDivElement);
    expect(closer).toBeInstanceOf(dom.window.HTMLButtonElement);
  });

  it('handles interpolations, quotes, attributes and unknown tags', async () => {
    const { html } = await import('../src/index.js');

    const dyn = 'dyn';
    const t = html(`<div class="${dyn}" ref="box"><a href="/x" ref="link">x</a><my-widget ref="w"></my-widget></div>`);
    const c1: Equal<typeof t.box, HTMLDivElement> = true;
    const c2: Equal<typeof t.link, HTMLAnchorElement> = true;
    const c3: Equal<typeof t.w, HTMLElement> = true;
    expect(c1 && c2 && c3).toBe(true);

    const single = html(`<input ref='field' />`);
    const c4: Equal<typeof single.field, HTMLInputElement> = true;
    expect(c4).toBe(true);

    const multi = html`\n  <section
          ref="sec"
        >
          <svg><circle ref="c" /></svg>
        </section>`;
    const c5: Equal<typeof multi.sec, HTMLElement> = true;
    expect(c5).toBe(true);
  });

  it('keeps Template metadata typed', async () => {
    const { html } = await import('../src/index.js');
    const t = html(`<div ref="box"></div>`);
    const isTemplate: Template<'<div ref="box"></div>'> = t;
    const rootIsElement: Equal<typeof isTemplate.root, Element | null> = true;
    const cloneHasRefs: Equal<ReturnType<typeof t.clone>['box'], HTMLDivElement> = true;
    expect(rootIsElement && cloneHasRefs).toBe(true);
  });
});
