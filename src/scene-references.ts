import type { ImageRow } from './controls'
import { isPortraitFile, supportsSourceImage, type Step, type Workflow } from './model'

export interface SceneReference {
  key: string
  row?: ImageRow
  browser: boolean
  characterId: string
}

// A dual-mapped Load Image node has two ways to fill one input. A standalone
// init_image has no filename editor and still needs its own browser row.
export function sceneReferences(workflow: Workflow | undefined, rows: ImageRow[], subjects: Map<string, string>, cast: Set<string>) {
  const entries: SceneReference[] = []
  const initial = rows.find(row => row.field.semantic === 'init_image')
  function add(browser: boolean, row?: ImageRow) {
    const key = row?.field.key ?? 'init_image'
    const assigned = subjects.get(key) ?? (entries.length ? '' : [...cast][0] ?? '')
    const characterId = cast.has(assigned) ? assigned : ''
    subjects.set(key, characterId)
    entries.push({ key, row, browser, characterId })
  }
  if (supportsSourceImage(workflow)) add(true, initial)
  for (const row of rows) if (row !== initial) add(false, row)
  return entries
}

export function sceneGuidance(entries: SceneReference[], step: Step, characters: { id: string; name: string }[], guide: boolean, directions: string) {
  const active = entries.flatMap(({ browser, row, characterId }, i) => {
    const field = row?.field
    const file = field && String(step.fields[field.key] ?? field.value).trim()
    const populated = (browser && step.source !== 'none') ||
      (field && file && (isPortraitFile(file) || !field.options.length || field.options.includes(file)))
    return populated ? [{ number: i + 1, character: characters.find(c => c.id === characterId) }] : []
  })
  // SCE's built-in hint describes one person. Use its additional directions
  // for multiple slots so each identity stays associated with its own image.
  const single = entries.length === 1 && active[0]
  const guidance = guide && entries.length > 1 && active.some(ref => ref.character)
    ? [
        ...active.map(ref => 'Reference ' + ref.number + ' is for ' + (ref.character?.name ?? 'the scene, not a character') + '.'),
        'Preserve each referenced facial identity separately. Follow the scene for clothing, action and surroundings.',
      ].join(' ')
    : ''
  return {
    hasReference: !!active.length,
    referenceCharacterId: single ? single.character?.id : undefined,
    guideReference: guide && !!single && (!!single.character || !characters.length),
    extra: [guidance, directions].filter(Boolean).join('\n'),
  }
}
