import MarkdownIt from 'markdown-it'

const parser = new MarkdownIt({ html: true })
export const markdownHtml = (source: string) => parser.render(source)
export type MarkdownFormat =
  | 'bold'
  | 'italic'
  | 'heading'
  | 'quote'
  | 'bullet'
  | 'ordered'
  | 'code'
  | 'table'
  | 'link'
  | 'image'
export function insertMarkdown(value: string, start: number, end: number, format: MarkdownFormat) {
  const selected = value.slice(start, end) || '文字'
  const inline: Partial<Record<MarkdownFormat, [string, string]>> = {
    bold: ['**', '**'],
    italic: ['*', '*'],
    code: ['`', '`'],
    link: ['[', '](https://example.com)'],
    image: ['![', '](https://example.com/image.png)'],
  }
  const pair = inline[format]
  let text: string
  if (pair) text = pair[0] + selected + pair[1]
  else {
    const body =
      format === 'table'
        ? '| 标题 | 标题 |\n| --- | --- |\n| 内容 | 内容 |'
        : selected
            .split('\n')
            .map(
              (line, index) =>
                (format === 'heading'
                  ? '## '
                  : format === 'quote'
                    ? '> '
                    : format === 'ordered'
                      ? `${index + 1}. `
                      : '- ') + line,
            )
            .join('\n')
    text =
      (start > 0 && value[start - 1] !== '\n' ? '\n' : '') +
      body +
      (value[end] && value[end] !== '\n' ? '\n' : '')
  }
  return {
    value: value.slice(0, start) + text + value.slice(end),
    start: start + (pair?.[0].length ?? 0),
    end: start + text.length - (pair?.[1].length ?? 0),
  }
}
