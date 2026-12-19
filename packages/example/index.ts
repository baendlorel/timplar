/**
 * timplar 简单示例 —— 在仓库根目录运行：
 *
 *   pnpm build && pnpm example
 *
 * timplar 运行时依赖全局 document，在 Node 里用 jsdom 提供一个。
 * 在浏览器中不需要这几行。
 */
import { JSDOM } from 'jsdom';
import { html } from 'timplar';

const dom = new JSDOM('<!doctype html><html><body></body></html>');
globalThis.document = dom.window.document;

// 解构出的 ref 就是对应元素，类型自动从标签名推导：
//   overlay -> HTMLDivElement
//   closer  -> HTMLButtonElement
//   title   -> HTMLHeadingElement
const { overlay, closer, title } = html(/* html */ `
  <div ref="overlay" class="modal-overlay">
    <div class="modal" role="dialog" aria-modal="true">
      <h2 ref="title" class="modal-title">Settings</h2>
      <button ref="closer" type="button" class="modal-close" aria-label="Close">×</button>
    </div>
  </div>
`);

const { asdfasdf } = html`<div ref="asdfasdf"></div>`;

closer.addEventListener('click', () => {
  overlay.classList.add('hidden');
});

console.log('title:', title.textContent);
console.log('overlay is HTMLDivElement:', overlay instanceof dom.window.HTMLDivElement);
console.log('closer is HTMLButtonElement:', closer instanceof dom.window.HTMLButtonElement);

// 非字面量字符串也能在运行时收集 ref（类型退化为 HTMLElement）
const markup = `<input ref="field" />`;
const dynamic = html(markup);
console.log('dynamic ref tag:', dynamic.field.tagName);

dom.window.close();
