import { messageOf } from './api'
import { live } from './live.svelte'
import type { Change } from './wire'

export class Resource<Value> {
  value = $state.raw<Value>()
  error = $state<string>()
  private asked = 0
  private readonly read: () => Promise<Value>

  constructor(read: () => Promise<Value>, isTouchedBy: (change: Change) => boolean) {
    this.read = read
    $effect(() =>
      live.listen((change) => {
        if (change === 'reconnected' || isTouchedBy(change)) {
          void this.load()
        }
      }),
    )
  }

  load = async (): Promise<void> => {
    this.asked += 1
    const asked = this.asked

    try {
      const value = await this.read()

      if (asked === this.asked) {
        this.value = value
        this.error = undefined
      }
    } catch (error) {
      if (asked === this.asked) {
        this.error = messageOf(error)
      }
    }
  }
}
