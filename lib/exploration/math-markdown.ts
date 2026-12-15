/** Accept TeX delimiters without treating prices as math. Leave code untouched. */
export function normalizeMathDelimiters(markdown: string): string {
  // Code fences and code spans take precedence over delimiter conversion. A
  // missing closing fence protects the remaining text during streamed output.
  const protectedCode = /(^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\2[^\S\n]*(?:\n|$)|$(?![\s\S])))|(`+)[^`]*?\3/gm
  const normalize = (text: string) => text
    .replace(/(?<!\\)\\\[([\s\S]*?)\\\]/g, (_, formula: string) => `\n$$\n${formula.trim()}\n$$\n`)
    .replace(/(?<!\\)\\\(([^\n]*?)\\\)/g, (_, formula: string) => `$$${formula.trim()}$$`)
  let output = ''
  let cursor = 0
  for (const match of markdown.matchAll(protectedCode)) {
    output += normalize(markdown.slice(cursor, match.index)) + match[0]
    cursor = match.index! + match[0].length
  }
  return output + normalize(markdown.slice(cursor))
}
