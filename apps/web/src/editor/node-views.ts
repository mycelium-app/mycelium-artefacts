import type { NoteKind } from '@artefacts/page-format/schema'
import type { Node } from 'prosemirror-model'
import type { MarkViewConstructor, NodeViewConstructor } from 'prosemirror-view'
import { mount, unmount } from 'svelte'

import Icon from '../lib/ui/Icon.svelte'
import type { IconName } from '../lib/ui/icons'
import Embed from './Embed.svelte'
import { referenceIn, type References } from './references'

const NOTES: Record<NoteKind, { icon: IconName; label: string }> = {
  note: { icon: 'info', label: 'Note' },
  tip: { icon: 'info', label: 'Tip' },
  important: { icon: 'info', label: 'Important' },
  warning: { icon: 'info', label: 'Warning' },
  caution: { icon: 'info', label: 'Caution' },
}

function element<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  className = '',
): HTMLElementTagNameMap[Tag] {
  const made = document.createElement(tag)
  made.className = className

  return made
}

const note: NodeViewConstructor = (node) => {
  const dom = element('aside', 'note')
  const mark = element('span', 'note-icon')
  const contentDOM = element('div', 'note-text')
  const { icon, label } = NOTES[node.attrs['kind'] as NoteKind] ?? NOTES.note
  const shown = mount(Icon, { target: mark, props: { name: icon, size: 17, label } })
  mark.contentEditable = 'false'
  dom.dataset['note'] = String(node.attrs['kind'])
  dom.append(mark, contentDOM)

  return {
    dom,
    contentDOM,
    ignoreMutation: (mutation) => mutation.type !== 'selection' && !contentDOM.contains(mutation.target),
    destroy: () => void unmount(shown),
  }
}

const task: NodeViewConstructor = (node, view, getPos) => {
  const dom = element('li', 'task')
  const box = element('button', 'task-box')
  const contentDOM = element('div', 'task-text')
  const tick = mount(Icon, { target: box, props: { name: 'check', size: 13 } })
  const show = (shown: Node) => {
    box.setAttribute('aria-checked', String(shown.attrs['checked']))
    box.setAttribute('aria-label', shown.firstChild?.textContent || 'To do')
  }

  box.type = 'button'
  box.setAttribute('role', 'checkbox')
  box.contentEditable = 'false'
  box.addEventListener('mousedown', (event) => event.preventDefault())
  box.addEventListener('click', () => {
    const position = getPos()
    const current = position === undefined ? null : view.state.doc.nodeAt(position)

    if (view.editable && position !== undefined && current) {
      view.dispatch(view.state.tr.setNodeAttribute(position, 'checked', !current.attrs['checked']))
    }
  })
  dom.append(box, contentDOM)
  show(node)

  return {
    dom,
    contentDOM,
    update: (next) => {
      if (next.type !== node.type) {
        return false
      }

      show(next)

      return true
    },
    ignoreMutation: (mutation) => mutation.type !== 'selection' && !contentDOM.contains(mutation.target),
    destroy: () => void unmount(tick),
  }
}

function embed(references: References): NodeViewConstructor {
  return (node, view) => {
    const dom = element('div', 'embedded')
    const shown = mount(Embed, {
      target: dom,
      props: {
        reference: {
          kind: node.attrs['kind'],
          target: node.attrs['target'],
          artboard: node.attrs['artboard'],
        },
        title: String(node.attrs['title']),
        references,
      },
    })
    dom.dataset['embed'] = String(node.attrs['kind'])

    return {
      dom,
      stopEvent: (event) => event.type === 'click' && !view.editable,
      ignoreMutation: () => true,
      destroy: () => void unmount(shown),
    }
  }
}

function link(references: References): MarkViewConstructor {
  return (mark) => {
    const dom = element('a')
    const address = String(mark.attrs['href'])
    const reference = referenceIn(address)
    const shown = reference && references(reference)

    if (!reference || shown?.href) {
      dom.href = shown?.href ?? address
    }

    dom.title = String(mark.attrs['title'] ?? '')

    if (!reference) {
      dom.rel = 'noopener noreferrer'
      dom.target = '_blank'
    }

    return { dom, contentDOM: dom }
  }
}

export function pageViews(references: References) {
  return {
    nodeViews: { note, task_item: task, embed: embed(references) },
    markViews: { link: link(references) },
  }
}
