import { el } from './controls'
import { livingCastOrigin, portraitOrigins, type LivingCastSettings } from './living-cast'
import type { Connection } from './model'
import type { Request } from './portrait-files'

// Keep one control per connection for the duration of the dialog. Changing
// references or presets must not reset a URL edit or a pending save.
export function livingCastControl(connection: Connection, saved: LivingCastSettings | undefined,
  request: Request, redraw: () => void, refresh: () => void) {
  const root = el('div', '', 'qg-living-cast')
  const label = el('label', '', 'qg-check')
  const toggle = el('input')
  toggle.type = 'checkbox'
  toggle.checked = saved?.useCustomLivingCastUrl ?? false
  label.append(toggle, document.createTextNode('Use custom ComfyUI Living Cast URL'))
  const row = el('div', '', 'qg-living-address')
  const input = el('input')
  input.type = 'url'
  input.placeholder = 'http://127.0.0.1:8188'
  input.autocomplete = 'off'
  input.spellcheck = false
  input.setAttribute('aria-label', 'ComfyUI Living Cast URL')
  const button = el('button', 'Refresh portraits', 'qg-outline')
  button.type = 'button'
  row.append(input, button, el('small', 'Enter the ComfyUI URL configured in SCE Living Cast.'))
  const status = el('small')
  status.setAttribute('role', 'status')
  root.append(label, row, status)
  let settings: LivingCastSettings = saved ?? {
    connectionId: connection.id, useCustomLivingCastUrl: false, customLivingCastUrl: '',
  }
  function display() {
    row.hidden = input.disabled = !toggle.checked
    input.value = settings.customLivingCastUrl
    input.setCustomValidity('')
    input.removeAttribute('aria-invalid')
  }
  display()
  let revision = 0
  function commit() {
    const url = toggle.checked ? livingCastOrigin(input.value) : settings.customLivingCastUrl
    if (toggle.checked && !url) {
      const reason = 'Enter an HTTP or HTTPS address for localhost or a private LAN IP, with no path.'
      input.setCustomValidity(reason)
      input.setAttribute('aria-invalid', 'true')
      status.textContent = reason
      return false
    }
    const changed = settings.useCustomLivingCastUrl !== toggle.checked || settings.customLivingCastUrl !== url
    settings = { ...settings, useCustomLivingCastUrl: toggle.checked, customLivingCastUrl: url ?? '' }
    display()
    if (!changed) return true
    const id = ++revision
    status.textContent = 'Saving…'
    void request('qg_scene_living_cast_save', { selection: settings }).then(() => {
      if (revision === id) status.textContent = ''
    }).catch(() => {
      if (revision === id) status.textContent = 'Could not save this setting. It applies only to this dialog.'
    })
    redraw()
    return true
  }
  toggle.onchange = () => {
    display()
    if (toggle.checked && !input.value) input.value = livingCastOrigin(connection.portraitOrigin ?? '') ?? ''
    commit()
    if (toggle.checked) { input.focus(); input.select() }
  }
  input.oninput = () => {
    input.setCustomValidity('')
    input.removeAttribute('aria-invalid')
    status.textContent = ''
  }
  input.onchange = commit
  input.onkeydown = event => {
    if (event.key === 'Enter') { event.preventDefault(); if (commit()) input.blur() }
  }
  button.onclick = () => { if (commit()) refresh() }
  return { root, origins: () => portraitOrigins(connection.portraitOrigin, settings) }
}
