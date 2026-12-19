class HTemplate {}

const templateCache = new Map<string, HTemplate>();

/**
 * 类似lit-html，会分析出是否在元素上，在元素上，生成attr节点，在元素内，生成comment节点
 */
export function html2(strings: TemplateStringsArray, ...values: any[]): string {
  const arr = new Array(strings.length + values.length);
  for (let i = 0, j = 0; i < strings.length; i++) {
    arr[j] = strings[i];
    j++;
    if (i < values.length) {
      arr[j] = values[i];
      j++;
    }
  }
  return arr.join('');
}
