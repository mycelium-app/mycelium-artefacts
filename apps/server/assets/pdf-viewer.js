;(function () {
  const SAVE_LABEL = 'Save as a new version'
  const query = new URLSearchParams(window.location.search)
  const file = /^(\/(?:api|_site)\/artefacts\/[0-9a-f-]{36}\/versions)\/(\d+)\/file$/.exec(
    query.get('file') || '',
  )
  const canSave = Boolean(file) && query.get('save') === '1'
  let base = file ? Number(file[2]) : 0

  document.addEventListener('webviewerloaded', function (event) {
    const options = event.detail.source.PDFViewerApplicationOptions

    options.set('disablePreferences', true)
    options.set('enableScripting', false)
  })

  function say(message) {
    document.getElementById('artefactSaveStatus').textContent = message
  }

  async function save(button) {
    button.disabled = true
    say('Saving.')

    try {
      const bytes = await window.PDFViewerApplication.pdfDocument.saveDocument()
      const response = await fetch(file[1] + '?base=' + base, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: bytes,
      })
      const result = await response.json().catch(function () {
        return {}
      })

      if (response.ok) {
        base = result.artefact.latestVersion
        say('Saved as version ' + base + '.')
      } else {
        say(result.message || 'The PDF could not be saved. Try again in a minute.')
      }
    } catch {
      say('The server could not be reached. Check your connection, then save again.')
    } finally {
      button.disabled = false
    }
  }

  function addSaveButton() {
    const download = document.getElementById('downloadButton')

    if (!download || !canSave) {
      return
    }

    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'toolbarButton artefactSave'
    button.title = SAVE_LABEL
    button.setAttribute('aria-label', SAVE_LABEL)
    button.innerHTML =
      '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path d="M12 3v12m0 0l-4-4m4 4l4-4M5 19h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    button.addEventListener('click', function () {
      save(button)
    })
    download.parentNode.insertBefore(button, download)

    const status = document.createElement('div')
    status.id = 'artefactSaveStatus'
    status.setAttribute('role', 'status')
    document.body.appendChild(status)
  }

  document.addEventListener('DOMContentLoaded', addSaveButton)
})()
