<script lang="ts">
  import { whenOf } from '../lib/format'
  import { phone } from '../lib/media.svelte'
  import Icon from '../lib/ui/Icon.svelte'
  import type { Comment } from '../lib/wire'
  import SidePanel from '../screens/SidePanel.svelte'
  import type { Thread, Threads } from './threads.svelte'

  let { threads, onclose }: { threads: Threads; onclose: () => void } = $props()

  let draft = $state('')
  let showsResolved = $state(false)
  let field = $state<HTMLTextAreaElement>()

  const shown = $derived(showsResolved ? threads.all : threads.open)
  const label = $derived(threads.current ? 'Reply' : 'Comment')
  const authorOf = ({ authorKind, authorName }: Comment) => (authorKind === 'person' ? 'You' : authorName)

  async function send(event?: SubmitEvent): Promise<void> {
    event?.preventDefault()
    const body = draft.trim()

    if (!body) {
      field?.focus()

      return
    }

    draft = ''
    const isSent = await threads.send(body)

    if (!isSent && !draft) {
      draft = body
    }
  }

  function press(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !phone.current) {
      event.preventDefault()
      void send()
    }
  }

  function choose(thread: Thread): void {
    threads.choose(thread.id)
  }

  $effect(() => {
    if (threads.isNew) {
      field?.focus()
    }
  })
</script>

{#snippet line(comment: Comment, number?: number)}
  <div class="comment">
    <div class="by">
      {#if number && shown.length > 1}<span class="number">{number}</span>{/if}
      <b>{authorOf(comment)}</b><time datetime={comment.createdAt}>{whenOf(comment.createdAt)}</time>
    </div>
    <p>{comment.body}</p>
  </div>
{/snippet}

<SidePanel title="Comments" width={290} {onclose} isMain={phone.current}>
  {#snippet tools()}
    {#if threads.all.length > 0}
      <button
        type="button"
        class="icon-button"
        aria-label="New comment"
        aria-pressed={threads.isNew}
        onclick={() => threads.startNew()}
      >
        <Icon name="add" size={17} />
      </button>
    {/if}
  {/snippet}
  {#if threads.error}<p class="error" role="alert">{threads.error}</p>{/if}
  <ul>
    {#each shown as thread (thread.id)}
      <li
        class={{ chosen: shown.length > 1 && thread.id === threads.current?.id, resolved: thread.resolved }}
        aria-current={thread.id === threads.current?.id ? 'true' : undefined}
      >
        {#if shown.length > 1}
          <button
            type="button"
            class="pick"
            aria-label="Reply to {authorOf(thread)}: {thread.body}"
            onclick={() => choose(thread)}
          ></button>
        {/if}
        {@render line(thread, thread.number)}
        {#each thread.replies as reply (reply.id)}{@render line(reply)}{/each}
        <button
          type="button"
          class="icon-button resolve"
          aria-label={thread.resolved ? 'Open again' : 'Resolve'}
          title={thread.resolved ? 'Open again' : 'Resolve'}
          onclick={() => threads.setResolved(thread, !thread.resolved)}
        >
          <Icon name={thread.resolved ? 'undo' : 'check'} size={15} />
        </button>
      </li>
    {/each}
  </ul>
  {#if threads.resolved.length > 0}
    <button
      type="button"
      class="button plain toggle"
      aria-expanded={showsResolved}
      onclick={() => (showsResolved = !showsResolved)}
    >
      {showsResolved ? 'Hide resolved' : `Show ${threads.resolved.length} resolved`}
    </button>
  {/if}
  {#snippet foot()}
    <form onsubmit={send}>
      <textarea
        bind:this={field}
        bind:value={draft}
        rows="1"
        maxlength="10000"
        aria-label={label}
        placeholder={label}
        onkeydown={press}></textarea>
      <button type="submit" class="send" aria-label="Send {label.toLowerCase()}"><Icon name="send" /></button>
    </form>
  {/snippet}
</SidePanel>

<style>
  ul {
    list-style: none;
    padding: 0;
  }

  li {
    position: relative;
    padding: 4px 0;
  }

  .chosen {
    background: var(--raise);
  }

  .pick {
    position: absolute;
    inset: 0;
  }

  .pick:hover {
    background: var(--hover);
    opacity: 0.4;
  }

  .pick:focus-visible {
    outline-offset: -2px;
  }

  .comment {
    position: relative;
    padding: 8px 16px;
    font-size: 13.5px;
    line-height: 20px;
  }

  .pick ~ .comment {
    pointer-events: none;
  }

  .resolved .comment {
    color: var(--mut);
  }

  .by {
    display: flex;
    gap: 8px;
    align-items: center;
    margin-bottom: 3px;
    padding-right: 32px;
  }

  b {
    font-weight: 600;
  }

  time {
    color: var(--mut);
    font-size: 13px;
  }

  .comment p {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .number {
    min-width: 18px;
    height: 18px;
    border-radius: 9px;
    display: grid;
    place-items: center;
    background: var(--acc);
    color: var(--on-acc);
    font-size: 11px;
    font-weight: 700;
  }

  .resolve {
    position: absolute;
    top: 6px;
    right: 8px;
  }

  @media (hover: hover) {
    .resolve {
      opacity: 0;
    }

    li:is(:hover, :focus-within) .resolve {
      opacity: 1;
    }
  }

  .error {
    padding: 0 16px;
    color: var(--danger);
  }

  .toggle {
    margin: 8px 16px;
  }

  form {
    display: flex;
    align-items: flex-end;
    gap: 6px;
    padding: 5px 5px 5px 13px;
    background: var(--raise);
    border-radius: 10px;
  }

  form:focus-within {
    outline: 2px solid var(--acc);
  }

  textarea {
    flex: 1;
    resize: none;
    outline: none;
    field-sizing: content;
    max-height: 160px;
    padding: 6px 0;
    font-size: 13.5px;
    line-height: 20px;
  }

  .send {
    flex: none;
    width: 32px;
    height: 32px;
    border-radius: 8px;
    display: grid;
    place-items: center;
    background: var(--acc);
    color: var(--on-acc);
  }

  .send:hover {
    background: var(--acc-hover);
  }

  @media (max-width: 720px) {
    textarea {
      font-size: 16px;
      padding: 10px 0;
    }

    .send {
      width: 40px;
      height: 40px;
    }
  }
</style>
