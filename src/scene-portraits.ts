import { isPortraitFile, portraitFolder, type Connection, type Step } from './model'
import type { Assignment, Request } from './portrait-files'

type Portrait = { filename: string; name: string; preview: string }
export interface ScenePortrait {
  automatic: boolean
  load: Promise<Portrait | null>
  accept: (filename?: string) => void
  restore: () => void
}

// Auto selections live only in the current form. The editable step contains
// explicit choices, so switching cast, workflows or servers cannot reuse an
// automatic path from a previous reference.
export function scenePortraits(step: Step, request: Request,
  assignment: (characterId: string, origin: string) => Promise<Assignment | null>) {
  const cleared = new Map<string, string>()
  const lookups = new Map<string, { characterId: string; load: Promise<Portrait | null> }>()
  let origins: string[] = []
  let automatic: Record<string, string> = {}
  let pending = 0

  async function lookup(connection: Connection, key: string, characterId: string, candidates: string[]) {
    const workflowId = step.workflowId
    let assigned: Assignment | null = null
    for (const origin of candidates) {
      assigned = await assignment(characterId, origin)
      if (origins !== candidates || lookups.get(key)?.characterId !== characterId ||
          connection.id !== step.connectionId || workflowId !== step.workflowId) return null
      if (assigned && assigned.origin !== origin) return null
      if (assigned) break
    }
    if (!assigned) return null
    const filename = portraitFolder + assigned.image
    if (!isPortraitFile(filename)) throw new Error('Invalid Living Cast portrait.')
    // The preview endpoint checks membership on the destination server. The
    // generation endpoint verifies it again immediately before submission.
    const preview = await request<string>('qg_preview_input_image',
      { connectionId: connection.id, workflowId, fieldKey: key, filename }, 10000)
    return { filename, name: assigned.name, preview }
  }

  return {
    reset() { cleared.clear(); lookups.clear() },
    refresh() { lookups.clear() },
    beginRender(next: string[]) {
      if (origins.length !== next.length || next.some((origin, i) => origins[i] !== origin)) {
        origins = next
        lookups.clear()
      }
      automatic = {}
      pending = 0
    },
    get pending() { return pending > 0 },
    selection(): Step { return { ...step, fields: { ...automatic, ...step.fields } } },
    clear(key: string, characterId: string) { cleared.set(key, characterId) },
    reference(connection: Connection, key: string, characterId: string, override: boolean,
      restore: () => void, update: () => void): ScenePortrait | undefined {
      if (cleared.get(key) !== characterId) cleared.delete(key)
      // Keep at most one thumbnail per input. Recheck assignments when the
      // character changes, including a return to a previously selected person.
      if (lookups.get(key)?.characterId !== characterId) lookups.delete(key)
      if (!origins.length || !characterId || connection.canPreviewInputs === false) return
      const auto = !override && !cleared.has(key) && !Object.hasOwn(step.fields, key)
      const fields = automatic
      if (auto) pending++
      let entry = lookups.get(key)
      if (!entry) {
        entry = { characterId, load: lookup(connection, key, characterId, origins) }
        lookups.set(key, entry)
      }
      return {
        automatic: auto, load: entry.load,
        accept(filename) {
          if (!auto || fields !== automatic) return
          if (filename) fields[key] = filename
          pending--
          update()
        },
        restore() {
          if (fields !== automatic) return
          cleared.delete(key)
          delete step.fields[key]
          restore()
        },
      }
    },
  }
}
