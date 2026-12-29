import '@excalidraw/excalidraw/index.css'

import { Excalidraw, serializeAsJSON } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from '@excalidraw/excalidraw/types'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'

export type Drawing = ExcalidrawInitialDataState & { source?: string }

type Options = {
  drawing: Drawing
  isReadOnly: boolean
  theme: 'dark' | 'light'
  onchange: (drawing: Drawing) => void
}

export type Shown = { show: (drawing: Drawing) => void; close: () => void }

export function openDrawing(host: HTMLElement, { drawing, isReadOnly, theme, onchange }: Options): Shown {
  let last: string | undefined
  let scene: ExcalidrawImperativeAPI | undefined
  const root = createRoot(host)
  const { elements = [], appState = {}, files = {}, source = 'mycelium' } = drawing

  root.render(
    createElement(Excalidraw, {
      initialData: {
        elements,
        appState: { ...appState, collaborators: new Map() },
        files,
        scrollToContent: true,
      },
      theme,
      viewModeEnabled: isReadOnly,
      langCode: 'en',
      excalidrawAPI: (api) => (scene = api),
      onChange: (changed, state, images) => {
        const text = serializeAsJSON(changed, state, images, 'local')
        const isFirst = last === undefined
        const isSame = text === last
        last = text

        if (!isFirst && !isSame && !isReadOnly) {
          onchange({ ...(JSON.parse(text) as Drawing), source })
        }
      },
    }),
  )

  return {
    show: ({ elements: theirs, files: images }) => {
      last = undefined
      scene?.addFiles(Object.values(images ?? {}))
      scene?.updateScene({ elements: theirs ?? [] })
    },
    close: () => root.unmount(),
  }
}
