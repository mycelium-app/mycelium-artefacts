import type { EditorView } from 'prosemirror-view'

export type Heading = { text: string; level: number; element: HTMLElement }

export function headingsOf(shown: EditorView): Heading[] {
  const headings: Heading[] = []
  shown.state.doc.forEach((node, offset) => {
    const element = shown.nodeDOM(offset)

    if (node.type.name === 'heading' && node.textContent && element instanceof HTMLElement) {
      headings.push({ text: node.textContent, level: Number(node.attrs['level']), element })
    }
  })

  return headings
}
