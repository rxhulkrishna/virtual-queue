import { $, show } from './ui.js'

const returnFocus = new WeakMap()

export function openDialog(dialog, fallback = 'main') {
  const previous = document.querySelector('dialog[open]')
  if (previous === dialog) return
  const origin = returnFocus.get(previous) || { opener: document.activeElement, fallback }
  previous?.close()
  dialog.returnValue = ''
  returnFocus.set(dialog, origin)
  dialog.showModal()
  dialog.addEventListener('close', () => {
    if (dialog.open || document.querySelector('dialog[open]') || document.activeElement !== document.body) return
    const { opener } = origin
    if (opener?.getClientRects().length && !opener.matches(':disabled')) opener.focus()
    if (document.activeElement === document.body) $(origin.fallback)?.focus()
  }, { once: true })
}

export async function copyLink(url, onSuccess) {
  const parent = document.querySelector('dialog[open]')
  try {
    await navigator.clipboard.writeText(url)
    if (!parent || parent.open) onSuccess()
  } catch {
    if ((parent && !parent.open) || document.querySelector('dialog[open]') !== parent) return
    $('manualLink').value = url
    openDialog($('copyDialog'))
    $('manualLink').select()
  }
}

export function mountDialogs() {
  $('copyDialog').onclose = () => { $('manualLink').value = '' }
  for (const button of document.querySelectorAll('[data-open]')) {
    button.setAttribute('aria-haspopup', 'dialog')
    button.onclick = () => openDialog($(button.dataset.open))
  }
  for (const button of document.querySelectorAll('[data-close]')) {
    button.onclick = () => button.closest('dialog').close()
  }
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return
      const { left, right, top, bottom } = dialog.getBoundingClientRect()
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
        dialog.close()
      }
    })
  }
}

export function confirmAction({ title, description, label, danger = false }) {
  const dialog = $('confirmDialog')
  show('confirmTitle', title)
  show('confirmDescription', description)
  show('confirmAction', label)
  $('confirmAction').classList.toggle('destructive', danger)
  openDialog(dialog)
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true })
  })
}
