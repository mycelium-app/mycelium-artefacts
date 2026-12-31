export const PAUSE = Symbol('PAUSE')

export type Pause = (milliseconds: number) => Promise<void>

export const realPause: Pause = (milliseconds) =>
  new Promise((done) => {
    setTimeout(done, milliseconds)
  })
