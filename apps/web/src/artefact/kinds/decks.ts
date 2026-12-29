export type Slide = { id: string; title: string; body: string[]; notes: string }
export type Deck = { slides: Slide[] }

export function deckOf(value: unknown): Deck {
  const { slides, ...rest } = value as { slides: Partial<Record<keyof Slide, unknown>>[] }

  return {
    ...rest,
    slides: slides.map((slide) => ({
      ...slide,
      id: String(slide.id),
      title: String(slide.title ?? ''),
      body: (slide.body as unknown[]).map(String),
      notes: String(slide.notes ?? ''),
    })),
  }
}

function freshId({ slides }: Deck): string {
  const numbers = slides.map(({ id }) => Number(/^s(\d+)$/.exec(id)?.[1] ?? 0))

  return `s${Math.max(0, ...numbers) + 1}`
}

function insert(deck: Deck, at: number, slide: Slide): Deck {
  return { ...deck, slides: deck.slides.toSpliced(at, 0, slide) }
}

export function addSlide(deck: Deck, after: number): Deck {
  return insert(deck, after + 1, { id: freshId(deck), title: '', body: [], notes: '' })
}

export function patchSlide(deck: Deck, at: number, patch: Partial<Slide>): Deck {
  return {
    ...deck,
    slides: deck.slides.map((slide, index) => (index === at ? { ...slide, ...patch } : slide)),
  }
}

export function moveSlide(deck: Deck, at: number, to: number): Deck {
  const slide = deck.slides[at]

  if (!slide || to < 0 || to >= deck.slides.length) {
    return deck
  }

  return { ...deck, slides: deck.slides.toSpliced(at, 1).toSpliced(to, 0, slide) }
}

export function duplicateSlide(deck: Deck, at: number): Deck {
  const slide = deck.slides[at]

  return slide ? insert(deck, at + 1, { ...slide, id: freshId(deck) }) : deck
}

export function removeSlide(deck: Deck, at: number): Deck {
  return deck.slides.length > 1 ? { ...deck, slides: deck.slides.toSpliced(at, 1) } : deck
}

export function clockOf(seconds: number): string {
  const parts = [Math.floor(seconds / 60), seconds % 60]

  return parts.map((part) => String(part).padStart(2, '0')).join(':')
}
