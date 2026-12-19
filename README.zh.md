# timplar

<p align="center">
  <img src="https://github.com/baendlorel/timplar/blob/master/assets/icon.v1.png?raw=true" width="240px" alt="logo" />
</p>

[English](README.md) | 简体中文

面向 HTML 字符串的类型级 `ref` 推导。写模板、解构 `ref` 元素，每个 ref 自动获得其所在标签的精确元素类型。

零运行时依赖，纯 ESM，TypeScript 7+。

## 安装

```bash
pnpm add timplar
```

## 快速开始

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

类型在编译期从字面量模板字符串推导 —— 不用传泛型、不用断言、不用 `querySelector<...>`：

- 同时识别 `ref="name"` 与 `ref='name'`
- 元素类型从 `HTMLElementTagNameMap` / `SVGElementTagNameMap` / `MathMLElementTagNameMap` 解析，未知标签或自定义标签回退为 `HTMLElement`
- 插值（`${cls}`）会保留模板字面量其余部分，插值之后的 ref 仍能推导
- 文本内容或注释里的 `ref=` 会被忽略

## API

### `html(source)`

以字面量字符串调用时，每个 ref 获得精确类型；非字面量字符串退化为 `Record<string, HTMLElement>`。

```ts
const t = html(`<div ref="box"></div>`);
t.box;      // HTMLDivElement
t.root;     // Element | null —— 模板中的第一个元素
t.fragment; // DocumentFragment —— 解析出的离屏模板
t.clone();  // 深拷贝并重新收集 ref，类型相同
```

### `html\`...\``

支持标签模板写法与插值，但 TypeScript 不会为标签模板参数推断字面量，因此 ref 类型为 `HTMLElement`：

```ts
const cls = 'x';
const t = html`<span ref="label" class="${cls}">hi</span>`;
t.label; // HTMLElement
```

需要精确类型时请使用函数调用形式（`html(\`...\`)`）。

### 类型

- `Template<S>` —— 字面量字符串 `S` 对应的模板对象
- `TemplateBase` —— `fragment`、`root`、`clone`
- `RefsOf<S>` —— 从字面量字符串 `S` 提取的 ref 映射
- `ElementOfTag<T>` —— 标签名对应的元素类型

## 说明

- 类型推导是启发式的：对每个 `ref` 属性，取它之前最近的 `<` 读取标签名，并跳过已经位于文本内容或注释中的 `<`。正常 HTML 都能正确推导；极端字符串（例如属性值里含 `<`）可能误判。
- 重复的 `ref` 名会求交元素类型。
- 运行时无论如何都通过 `querySelectorAll('[ref]')` 收集 ref，与类型推导结果无关。

## License

MIT
