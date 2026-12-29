<script lang="ts">
  import Header from '../frame/Header.svelte'
  import { router } from '../lib/router.svelte'
</script>

<svelte:head><title>Not found</title></svelte:head>
<Header title="Not found" />
<div>
  <p>This does not exist. It may have been deleted, or the link is not complete.</p>
  <a class="button" href={router.to('/artefacts')}>All artefacts</a>
</div>

<style>
  div {
    padding: 8px 24px;
    display: grid;
    gap: 14px;
    justify-items: start;
  }
</style>
