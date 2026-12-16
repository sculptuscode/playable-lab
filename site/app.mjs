import { actions, applyPatch, behaviors, createState, validConcept, validConcepts, validSpec, verify, step } from './engine.mjs'
import { exampleConcepts, fixtureDraft } from './fixtures.mjs'
import { memoryContext, validRecord } from './memory.mjs'
import { live } from './live.mjs'

const el = id => document.getElementById(id)
const selectedSource = () => el('mode')?.value || 'fixture'
const show = (id, visible) => { el(id).hidden = !visible }
const set = (id, value) => { el(id).textContent = value }
const make = (tag, value, className) => {
  const element = document.createElement(tag)
  if (value) element.textContent = value
  if (className) element.className = className
  return element
}
const names = { apple: 'Apple', pear: 'Pear', berry: 'Berry', plum: 'Plum' }
const plural = { apple: 'apples', pear: 'pears', berry: 'berries', plum: 'plums' }
const storageKey = 'playable-lab-trials-v1'
const layout = document.querySelector('.layout')
// Both recordings start loading at once, so a direct Replay link renders the right run first.
let recorded = null
const recordedRun = fetch('./night-market-replay.json').then(async response => response.ok ? response.json() : null).catch(() => null)
const loading = await fetch('./orchard-replay.json')
const sample = await loading.json()
if (!live) {
  el('source-label')?.remove()
  el('import')?.closest('.file-control')?.setAttribute('hidden', '')
}
el('brief').value = sample.brief
el('criteria').value = sample.criteria

let replay = sample
let importedRun = false
let studio = { source: 'fixture' }
let view = null
let stage = 'brief'
let revealedStage = null
const stages = { brief: 'Write the brief', concepts: 'Choose a concept', playable: 'Try the playable', verification: 'Verify the mechanic', final: 'Finish the playable' }
let currentVersion = 'after'
let displayed
let playState
let busy = false
let configRequest
let records = []
try {
  const saved = JSON.parse(localStorage.getItem(storageKey) || '[]')
  if (Array.isArray(saved)) records = saved.filter(validRecord).slice(-12)
} catch {
  // The replay and studio work even when browser storage is unavailable.
}

function summary(report) {
  const list = make('ul', '', 'check-list')
  for (const check of report.checks) {
    const row = make('li')
    const heading = make('div', '', 'check-title')
    heading.append(make('span', check.name), make('span', { pass: 'Pass', fail: 'Fail', unknown: 'Unknown' }[check.status], `check-state ${check.status}`))
    row.append(heading, make('p', check.detail, 'check-detail'))
    list.append(row)
  }
  return list
}

function fruit(kind) {
  const piece = make('span', '', `fruit ${kind}`)
  piece.setAttribute('aria-hidden', 'true')
  return piece
}

function renderGame(focusNext = false) {
  const board = el('board')
  const tray = el('tray')
  board.replaceChildren()
  tray.replaceChildren()
  const state = playState
  const spec = displayed?.spec
  show('game-column', Boolean(spec))
  el('art-source').hidden = !spec
  if (!state) return
  const open = new Set(actions(state).map(action => action.id))
  for (const [id, tile] of spec.tiles.entries()) {
    if (!state.board.includes(id)) {
      board.append(make('span', '', 'tile empty'))
      continue
    }
    const locked = state.locked.includes(id)
    const button = make('button', '', `tile${locked ? ' locked' : ''}`)
    button.disabled = !open.has(id)
    button.setAttribute('aria-label', `${names[tile.kind]}${locked ? ' (locked)' : ''}`)
    button.dataset.tile = id
    button.append(fruit(tile.kind))
    if (locked) {
      const lock = make('span', '', 'lock')
      lock.setAttribute('aria-hidden', 'true')
      button.append(lock)
    }
    board.append(button)
  }
  for (let index = 0; index < 5; index++) {
    const kind = spec.tiles[state.tray[index]]?.kind
    const slot = make('div', '', 'tray-slot')
    slot.setAttribute('aria-label', kind ? names[kind] : 'Empty slot')
    if (kind) slot.append(fruit(kind))
    tray.append(slot)
  }
  set('matches', `${state.matches} / 4 sets`)
  if (focusNext) (board.querySelector('button:enabled') || el('reset')).focus({ preventScroll: true })
}

const effects = {
  unlock: 'open the crate', rescue: 'return the oldest stray tile', cascade: 'open the crate and return a stray tile',
}

function openGame(spec, concept, image, artwork) {
  displayed = spec && { spec, concept }
  playState = spec ? createState(spec) : null
  renderGame()
  el('artwork').hidden = !image
  if (image) el('artwork').src = `data:${image.mimeType};base64,${image.data}`
  else el('artwork').removeAttribute('src')
  if (!spec) return
  set('game-title', concept.title === 'Orchard Sort' ? 'The harvest crate' : concept.title)
  show('game-title', view !== 'replay' || concept.title === 'Orchard Sort')
  const trigger = plural[concept.trigger]
  const effect = effects[concept.behavior]
  set('instructions', `Tap three of a kind to clear a set. Match ${trigger} to ${effect}.`)
  set('game-status', 'Keep a free tray slot for your next pick')
  el('game').classList.toggle('prototype', !artwork || artwork === 'Initial prototype')
  el('game').classList.toggle('final-art', Boolean(image))
  set('art-source', artwork || 'Mechanic prototype')
}

el('board').addEventListener('click', event => {
  const button = event.target.closest('button[data-tile]')
  if (!button || !displayed) return
  const result = step(displayed.spec, playState, { type: 'pick', id: Number(button.dataset.tile) })
  playState = result.state
  renderGame(event.detail === 0)
  const messages = {
    match: 'Set cleared', unlock: 'Crate opened', returnOldest: 'Stray fruit returned',
  }
  const feedback = result.events.flatMap(item => messages[item.type] || []).join(' · ')
  if (playState.status === 'won') set('game-status', 'Harvest sorted. All four sets cleared.')
  else if (playState.status === 'lost') set('game-status', playState.tray.length >= 5 ? 'Tray full. Reset to try again.' : 'No fruit left to pick. Reset to try again.')
  else set('game-status', feedback || `${playState.tray.length} of 5 tray slots used`)
})

el('reset').addEventListener('click', () => {
  if (!displayed) return
  playState = createState(displayed.spec)
  renderGame()
  set('game-status', 'Board reset')
})

function presentReplay() {
  const { concept, initial, before, after, patch, spec, image, artwork } = replay
  const original = currentVersion === 'before' && before
  const recordedVertex = replay.source === 'vertex'
  set('page-context', replay === recorded ? 'Fig. 2  /  Locked plums' : 'Verification & Replay')
  set('page-title', concept.title)
  set('page-deck', '')
  set('provenance', recordedVertex ? 'Vertex AI run · Offline replay' : 'Offline sample · No model calls')
  const planted = replay.failureOrigin === 'controlled regression'
  const lantern = replay === recorded
  set('case-title', lantern
    ? (original ? 'Three locked plums, no way out' : 'Pears release the plums')
    : replay === sample ? 'Why the crate stayed shut' : 'Generation and validation')
  set('case-summary', lantern
    ? (original
      ? 'I changed the unlock rule to require a match of the three plums it keeps locked. The verifier found no way to clear the board.'
      : 'The model called the verifier and patched one rule. Only after the board passed verification did the pipeline generate and review the artwork. Harbor Signal uses this repaired board with a different scene.')
    : recordedVertex ? 'Inspect the recorded production run and its checks.'
      : 'An offline sample of the same verification and repair steps.')
  show('harbor-link', lantern && !original)
  const failed = before?.checks.filter(check => check.status !== 'pass').map(check => check.name) ?? []
  const faultKind = patch && initial?.rules?.[patch.rule]?.kind
  const fixedKind = patch?.replacement?.kind
  const note = el('version-note')
  note.replaceChildren()
  note.classList.toggle('broken', Boolean(original))
  if (original) {
    const cause = faultKind
      ? ` The rule waits for ${plural[faultKind]} instead of ${plural[concept.trigger]}, so matching ${plural[concept.trigger]} will not ${effects[concept.behavior]}.`
      : ''
    if (lantern) note.append(make('strong', 'Controlled fault. '), 'The verifier flagged ' + failed.join(', ') + '.')
    else note.append(make('strong', planted ? 'Deliberately broken.' : 'Broken on purpose.'),
      `${planted ? ' A fault was planted in the generated rule to test the repair.' : ' The saved sample starts with a faulty rule.'}${cause}`,
      failed.length ? ` The verifier caught it: ${failed.join(', ')} fail.` : '')
    if (patch?.reason) {
      const reason = make('details')
      reason.append(make('summary', 'Recorded repair rationale'), make('p', patch.reason))
      note.append(reason)
    }
  } else if (before) {
    const solved = after?.solution?.length ? ` and the board clears in ${after.solution.length} taps` : ''
    const change = faultKind && fixedKind ? ` One rule changed (${plural[faultKind]} → ${plural[fixedKind]}).` : ''
    note.append(make('strong', 'Repaired and validated.'), `${change} All ${after.checks.length} checks pass${solved}.`)
  }
  show('version-note', Boolean(before))
  show('versions', Boolean(before))
  el('before').setAttribute('aria-pressed', String(Boolean(original)))
  el('after').setAttribute('aria-pressed', String(!original))
  const evidence = original || after
  const passing = evidence.checks.filter(check => check.status === 'pass').length
  set('case-validation-title', before
    ? `Verification results · ${original ? 'Before repair' : 'Validated build'}: ${passing} of ${evidence.checks.length} pass`
    : 'Verification results')
  el('case-checks').replaceChildren(summary(evidence))
  const caseContext = el('case-context')
  caseContext.replaceChildren(make('p', replay.brief), make('p', replay.criteria))
  for (const option of replay.concepts ?? [concept]) {
    caseContext.append(make('p', `${option.title} — ${option.pitch}`))
  }
  if (recordedVertex) {
    caseContext.append(make('p', 'The tray starts empty. To set up a rescue, pick a stray fruit before completing the trigger match.'))
  }
  if (replay.run?.length) {
    const trace = make('details')
    trace.append(make('summary', 'Generation trace'))
    for (const entry of replay.run) {
      const usage = entry.usage
      const tokens = usage ? ` · ${usage.promptTokenCount ?? 'unknown'} input / ${usage.candidatesTokenCount ?? 'unknown'} output tokens` : ''
      const tool = entry.tool ? ` · ${entry.tool}` : ''
      const memory = entry.memoryIds?.length ? ` · ${entry.memoryIds.length} trial notes` : ''
      const thinking = entry.receipt?.thinking ? ` · ${entry.receipt.thinking}` : ''
      trace.append(make('p', `${entry.stage} · ${entry.model}${thinking}${tokens}${tool}${memory}`))
    }
    caseContext.append(trace)
  }
  if (replay.referenceEvidence?.review?.summary) caseContext.append(make('p', replay.referenceEvidence.review.summary))
  openGame(original ? initial : spec, concept, original ? null : image, original ? 'Initial prototype' : artwork)
  if (original && faultKind) {
    set('instructions', `Intended rule: match ${plural[concept.trigger]} to ${effects[concept.behavior]}. In this broken build the rule waits for ${plural[faultKind]}, so that never happens.`)
  }
}

// The page URL mirrors the view (?replay or ?studio) plus the replay version and example,
// so refresh, sharing and Back/Forward land where the visitor was.
function readLocation() {
  const params = new URLSearchParams(location.search)
  return {
    view: params.has('replay') ? 'replay' : 'studio',
    version: params.get('version') === 'before' ? 'before' : 'after',
    run: params.get('run') === 'orchard' ? 'fixture' : 'live',
  }
}

function writeLocation(push) {
  const query = view === 'replay'
    ? ['replay', currentVersion === 'before' && 'version=before', !importedRun && el('saved-run').value === 'fixture' && 'run=orchard'].filter(Boolean).join('&')
    : 'studio'
  const url = `${location.pathname}?${query}`
  if (url === location.pathname + location.search) return
  history[push ? 'pushState' : 'replaceState'](null, '', url)
}

function chosenReplay() {
  if (importedRun) return replay
  return el('saved-run').value === 'fixture' || !recorded ? sample : recorded
}

function switchView(next, { push = false } = {}) {
  if (busy || next === view) return
  view = next
  show('replay-panel', view === 'replay')
  show('replay-bar', view === 'replay')
  show('studio-panel', view === 'studio')
  show('workflow', view === 'studio')
  show('page-context', view === 'replay')
  layout.classList.toggle('studio', view === 'studio')
  show('replay-tab', view === 'studio')
  if (view === 'replay') {
    revealedStage = null
    layout.classList.remove('single', 'final-stage')
    replay = chosenReplay()
    presentReplay()
    if (!recorded) {
      recordedRun.then(run => {
        if (!run || importedRun || view !== 'replay' || el('saved-run').value !== 'live' || replay === run) return
        replay = run
        presentReplay()
      })
    }
  } else {
    configRequest ??= live ? live.enabled().then(enabled => {
      el('vertex-option').disabled = !enabled
    }).catch(() => {}) : Promise.resolve()
    set('page-title', 'Playable Studio')
    const { spec, concept, image, artwork } = studio
    openGame(spec, concept, image, artwork)
    syncStudio()
  }
  if (push) {
    writeLocation(true)
    window.scrollTo(0, 0)
    el('page-title').tabIndex = -1
    el('page-title').focus({ preventScroll: true })
  }
}

function updateWorkflowFade() {
  const nav = el('workflow')
  if (!nav) return
  const overflows = nav.scrollWidth > nav.clientWidth + 1
  nav.dataset.fadeLeft = String(overflows && nav.scrollLeft > 2)
  nav.dataset.fadeRight = String(overflows && nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 2)
}

function revealWorkflowStep(button) {
  const nav = el('workflow')
  if (!nav || !button) return
  if (nav.scrollWidth > nav.clientWidth + 1) {
    if (button === nav.firstElementChild) {
      nav.scrollLeft = 0
    } else if (button === nav.lastElementChild) {
      nav.scrollLeft = nav.scrollWidth - nav.clientWidth
    } else {
      const pad = 24
      const navRect = nav.getBoundingClientRect()
      const btnRect = button.getBoundingClientRect()
      if (btnRect.left - pad < navRect.left) {
        nav.scrollLeft -= navRect.left - (btnRect.left - pad)
      } else if (btnRect.right + pad > navRect.right) {
        nav.scrollLeft += (btnRect.right + pad) - navRect.right
      }
    }
  }
  updateWorkflowFade()
}

function syncStudio() {
  const isLive = selectedSource() === 'vertex'
  set('provenance', isLive ? 'Vertex AI · Live requests' : 'Offline sample · No model calls')
  set('page-deck', isLive
    ? 'Turn a creative brief into a playable prototype via Vertex AI'
    : 'Step through brief, concepts, playable, verification and final with a saved sample (Orchard Sort)')
  set('generate', isLive ? 'Generate three concepts' : 'Load sample concepts')
  el('brief').readOnly = !isLive
  el('criteria').readOnly = !isLive
  if (!isLive) {
    el('brief').value = sample.brief
    el('criteria').value = sample.criteria
  }
  show('fixture-note', !isLive && stage === 'brief')
  const available = { brief: true, concepts: studio.concepts, playable: studio.spec, verification: studio.report, final: studio.report?.passed }
  const orderedStages = Object.keys(stages)
  const activeIndex = orderedStages.indexOf(stage)
  for (const [index, name] of orderedStages.entries()) {
    const button = el(`step-${name}`)
    button.disabled = !available[name]
    button.toggleAttribute('data-complete', Boolean(available[name]) && index < activeIndex)
    if (name === stage) button.setAttribute('aria-current', 'step')
    else button.removeAttribute('aria-current')
  }
  if (view === 'studio' && stage !== revealedStage) {
    revealedStage = stage
    revealWorkflowStep(el(`step-${stage}`))
  } else if (view === 'studio') {
    updateWorkflowFade()
  }
  set('studio-heading', stage === 'brief' && !isLive ? 'Inspect the sample brief' : stages[stage])
  show('brief-form', stage === 'brief')
  show('concept-stage', stage === 'concepts')
  show('playable-stage', stage === 'playable')
  show('verify-stage', stage === 'verification')
  show('art-stage', stage === 'final')
  const showBoard = Boolean(studio.spec) && ['playable', 'verification', 'final'].includes(stage)
  show('game-column', showBoard)
  layout.classList.toggle('single', !showBoard)
  set('playable-pitch', studio.concept?.pitch ?? '')
  set('verify-outcome', studio.report?.passed ? 'A clear path and the promised mechanic were observed.' : 'The board needs a rule change before artwork.')
  show('finish', Boolean(studio.report?.passed))
  show('repair', Boolean(studio.report && !studio.report.passed && !studio.patch))
  show('repair-note', Boolean(studio.patch))
  show('reference-label', isLive && !studio.artwork)
  show('notes-stage', stage === 'verification' || stage === 'final')
  show('save-replay', stage === 'final' && Boolean(studio.artwork))
  show('apply-art', !studio.artwork)
  show('art-help', !studio.artwork)
  layout.classList.toggle('final-stage', stage === 'final' && showBoard)
  show('art-review', Boolean(studio.referenceEvidence || studio.artwork))
  if (studio.referenceEvidence) set('art-review', studio.referenceEvidence.review.summary)
  else set('art-review', studio.artwork ? 'Final artwork applied' : '')
  el('decision-form').querySelector('[value=approved]').disabled = !studio.report?.passed
  set('apply-art', isLive ? 'Generate artwork' : 'Apply sample artwork')
  el('apply-art').disabled = Boolean(studio.artwork)
  set('art-help', isLive ? 'Supply a PNG, JPEG or WebP style reference under 1 MB.' : 'Apply the original Orchard Sort artwork to the verified board.')
  el('studio-checks').replaceChildren(...(studio.report ? [summary(studio.report)] : []))
  if (studio.patch) el('repair-detail').replaceChildren(make('p', studio.patch.reason), summary(studio.before))
  const concepts = el('concepts')
  concepts.replaceChildren()
  for (const concept of studio.concepts ?? []) {
    const button = make('button', concept.title, 'concept')
    button.setAttribute('aria-pressed', String(concept === studio.concept))
    button.append(make('span', concept.pitch), make('span', behaviors[concept.behavior]))
    button.addEventListener('click', () => selectConcept(concept))
    concepts.append(button)
  }
}

async function work(message, callback) {
  if (busy) return
  busy = true
  const previousStage = stage
  const panel = el('studio-panel')
  panel.inert = true
  set('studio-status', message)
  try {
    set('studio-status', await callback())
  } catch (error) {
    set('studio-status', error.message)
  } finally {
    busy = false
    panel.inert = false
    syncStudio()
    if (stage !== previousStage) el('studio-heading').focus()
  }
}

function openStage(next) {
  if (busy) return
  stage = next
  set('studio-status', '')
  syncStudio()
  el('studio-heading').focus()
}

for (const name of Object.keys(stages)) el(`step-${name}`).addEventListener('click', () => openStage(name))
el('workflow').addEventListener('scroll', updateWorkflowFade, { passive: true })
window.addEventListener('resize', updateWorkflowFade, { passive: true })
el('finish').addEventListener('click', () => openStage('final'))

const inputs = () => ({ brief: studio.brief, criteria: studio.criteria, concept: studio.concept, records })
const trace = (stage, result) => ({
  stage, model: result.model, usage: result.usage, memoryIds: result.memoryIds,
  tool: result.tool, toolUsage: result.toolUsage, receipt: result.receipt, toolReceipt: result.toolReceipt,
})

el('brief-form').addEventListener('submit', event => {
  event.preventDefault()
  work('Preparing three concepts…', async () => {
    const brief = el('brief').value.trim()
    const criteria = el('criteria').value.trim()
    if (!brief || !criteria) throw new Error('Enter a brief and creative criteria')
    const source = selectedSource()
    const next = { source, brief, criteria, run: [] }
    if (source === 'vertex') {
      const result = await live.request('ideas', { brief, criteria, records })
      next.concepts = result.data.concepts
      next.run.push(trace('Concepts', result))
    } else next.concepts = exampleConcepts
    studio = next
    stage = 'concepts'
    el('reason').value = ''
    openGame(null)
    const memoryCount = memoryContext(records, inputs(), 'on', source).length
    if (source === 'fixture') {
      return 'Three sample concepts loaded'
    }
    return `Three concepts generated · ${memoryCount} relevant trial notes`
  })
})

function selectConcept(concept) {
  work('Building the prototype…', async () => {
    const { source, brief, criteria, concepts, run } = studio
    const result = source === 'vertex' ? await live.request('draft', { brief, criteria, concept, records }) : null
    const spec = result ? result.data : fixtureDraft(concept, concept === exampleConcepts[0])
    studio = { source, brief, criteria, concepts, concept, spec, run: run.filter(entry => entry.stage === 'Concepts') }
    if (result) studio.run.push(trace('Prototype', result))
    // An unsaved approval or rejection reason belongs to the previous concept, never to this one.
    el('reason').value = ''
    stage = 'playable'
    openGame(spec, concept)
    return 'Prototype ready to play and validate'
  })
}

el('verify').addEventListener('click', () => {
  work('Checking the board…', async () => {
    studio.report = verify(studio.spec, studio.concept)
    stage = 'verification'
    return studio.report.passed ? 'Mechanics verified' : 'Validation found a mechanical failure'
  })
})

el('repair').addEventListener('click', () => {
  work('Inspecting the failure and preparing one rule replacement…', async () => {
    const { source, spec, report } = studio
    const problem = report.checks.filter(check => check.status !== 'pass').map(check => check.detail).join('. ')
    const result = source === 'vertex' ? await live.request('repair', { ...inputs(), spec, report: problem }) : null
    const patch = result?.data || sample.patch
    const patched = result?.spec || applyPatch(spec, patch)
    const after = verify(patched, studio.concept)
    Object.assign(studio, { initial: spec, before: report, patch, spec: patched, report: after })
    if (result) studio.run.push(trace('Repair', result))
    openGame(patched, studio.concept)
    return after.passed ? 'One rule replaced. Revalidation passed.' : 'One rule replaced. Revalidation still found a failure.'
  })
})

function readImage(file) {
  return new Promise((resolve, reject) => {
    if (!file || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 1_000_000) {
      reject(new Error('Choose a PNG, JPEG or WebP reference under 1 MB'))
      return
    }
    const reader = new FileReader()
    reader.onload = () => resolve({ mimeType: file.type, data: reader.result.split(',')[1] })
    reader.onerror = () => reject(new Error('Could not read the reference image'))
    reader.readAsDataURL(file)
  })
}

el('apply-art').addEventListener('click', () => {
  work('Preparing final artwork…', async () => {
    if (studio.source === 'vertex') {
      const reference = await readImage(el('reference').files[0])
      const result = await live.request('art', { ...inputs(), spec: studio.spec, reference })
      studio.referenceEvidence = result.referenceEvidence
      studio.run.push(trace('Artwork', result), trace('Artwork QC', {
        model: result.referenceEvidence.receipt.modelVersion || result.referenceEvidence.receipt.model,
        usage: result.referenceEvidence.receipt.usage, receipt: result.referenceEvidence.receipt,
      }))
      if (!result.referenceEvidence.review.passed) return 'Artwork review requested a revision'
      studio.image = result.image
      studio.artwork = 'Nano Banana 3 · Reference-guided artwork'
    } else studio.artwork = 'Original interface artwork'
    openGame(studio.spec, studio.concept, studio.image, studio.artwork)
    return 'The board is ready to download as a replay.'
  })
})

el('decision-form').addEventListener('submit', event => {
  event.preventDefault()
  work('Saving trial evidence…', async () => {
    const record = {
      id: crypto.randomUUID(), at: new Date().toISOString(), source: studio.source,
      behavior: studio.concept.behavior, brief: studio.brief, criteria: studio.criteria,
      verdict: event.submitter.value, reason: el('reason').value.trim(),
      validation: studio.report.passed ? 'passed' : 'failed',
    }
    if (!validRecord(record)) throw new Error('Enter an approval or rejection reason')
    const updated = [...records, record].slice(-12)
    localStorage.setItem(storageKey, JSON.stringify(updated))
    records = updated
    el('reason').value = ''
    return 'Trial note saved in this browser'
  })
})

function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  const link = make('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

el('save-notes').addEventListener('click', () => download('playable-lab-trials.json', records))
el('save-replay').addEventListener('click', () => {
  const { source, brief, criteria, concepts, concept, spec, initial, before, patch, report, artwork, image, run, referenceEvidence } = studio
  download('playable-lab-replay.json', { version: 1, source, brief, criteria, concepts, concept, spec, initial, before, patch, after: report, artwork, image, run, referenceEvidence })
})

el('import').addEventListener('change', async event => {
  try {
    const file = event.target.files[0]
    if (!file || file.size > 12_000_000) throw new Error('Choose a replay JSON file under 12 MB')
    const saved = JSON.parse(await file.text())
    const textFields = [saved.brief, saved.criteria]
    if (saved.version !== 1 || !['vertex', 'fixture'].includes(saved.source)
        || !textFields.every(value => typeof value === 'string' && value.length <= 1200)
        || !validSpec(saved.spec) || !validConcept(saved.concept)
        || !validConcepts({ concepts: saved.concepts })) throw new Error('This is not a supported Playable Lab replay')
    const image = saved.image
    if (image && (!['image/png', 'image/jpeg', 'image/webp'].includes(image.mimeType)
        || typeof image.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(image.data))) {
      throw new Error('The replay contains an invalid background image')
    }
    const after = verify(saved.spec, saved.concept)
    if (!after.passed) throw new Error('The imported board did not pass mechanical validation')
    const before = validSpec(saved.initial) ? verify(saved.initial, saved.concept) : null
    replay = { ...saved, before, after, run: Array.isArray(saved.run) ? saved.run.filter(entry => entry && typeof entry.model === 'string') : [] }
    importedRun = true
    el('saved-run').selectedIndex = -1
    currentVersion = 'after'
    presentReplay()
    writeLocation(false)
    set('replay-status', '')
  } catch (error) {
    set('replay-status', error.message)
  } finally {
    event.target.value = ''
  }
})

function resetStudio() {
  studio = { source: selectedSource() }
  stage = 'brief'
  el('reason').value = ''
  openGame(null)
  syncStudio()
  set('studio-status', '')
}

el('mode')?.addEventListener('change', resetStudio)
for (const field of ['brief', 'criteria']) {
  el(field).addEventListener('input', () => {
    if (studio.concepts) resetStudio()
  })
}
el('saved-run').addEventListener('change', async () => {
  importedRun = false
  if (el('saved-run').value === 'live') await recordedRun
  replay = chosenReplay()
  currentVersion = 'after'
  presentReplay()
  writeLocation(true)
})
// Pressing the active tab or version again keeps the current board and its progress.
el('replay-tab').addEventListener('click', () => switchView('replay', { push: true }))
el('open-studio').addEventListener('click', () => switchView('studio', { push: true }))
for (const version of ['before', 'after']) {
  el(version).addEventListener('click', () => {
    if (version === currentVersion) return
    currentVersion = version
    presentReplay()
    writeLocation(true)
  })
}

function applyLocation() {
  const wanted = readLocation()
  if (!importedRun) el('saved-run').value = wanted.run
  currentVersion = wanted.version
  if (wanted.view !== view) switchView(wanted.view)
  else if (view === 'replay') {
    replay = chosenReplay()
    presentReplay()
  }
}
window.addEventListener('popstate', applyLocation)

const initial = readLocation()
recorded = initial.view === 'replay' && initial.run === 'live' ? await recordedRun : null
recordedRun.then(run => {
  recorded = run
  if (run) show('saved-run-label', true)
})
applyLocation()
document.body.dataset.view = 'ready'
