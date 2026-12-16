import { actions, createState, step } from './engine.mjs'

const names = { apple: 'Copper coil', pear: 'Amber lens', berry: 'Silver prism', plum: 'Blue shutter' }
const plural = { apple: 'copper coils', pear: 'amber lenses', berry: 'silver prisms', plum: 'blue shutters' }
const finishes = { apple: 'coil', pear: 'lens', berry: 'prism', plum: 'shutter' }
const signal = document.querySelector('#signal')
const board = document.querySelector('#signal-board')
const tray = document.querySelector('#signal-tray')
const status = document.querySelector('#signal-status')
const sets = document.querySelector('#sets')
const reset = document.querySelector('#reset-signal')
const play = document.querySelector('#play')
const next = document.querySelector('#signal-next')
function markSection() {
  const active = location.hash === '#signal' ? 'playable' : 'overview'
  const skip = document.querySelector('.project-skip')
  if (skip) skip.hash = active === 'playable' ? 'signal' : 'main'
  for (const link of document.querySelectorAll('a[data-section]')) {
    if (link.dataset.section === active) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
}
window.addEventListener('hashchange', markSection)
markSection()

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

function part(kind) {
  const shape = document.createElement('span')
  shape.className = `part ${finishes[kind]}`
  shape.setAttribute('aria-hidden', 'true')
  return shape
}

function start(spec) {
  let state = createState(spec)
  const tiles = spec.tiles.map(({ kind }, index) => {
    const tile = document.createElement('button')
    tile.type = 'button'
    tile.className = 'signal-tile'
    tile.append(part(kind))
    tile.addEventListener('click', event => pick(index, event.detail === 0))
    board.append(tile)
    return tile
  })
  const slots = Array.from({ length: 5 }, () => {
    const slot = document.createElement('span')
    slot.className = 'signal-slot'
    tray.append(slot)
    return slot
  })

  // The Play button marks the trigger tiles until the first pick and briefly spotlights the board on every click.
  let hinting = false
  let cueTimer = 0
  const trigger = spec.rules[0]?.kind

  function pulseSignal() {
    clearTimeout(cueTimer)
    delete signal.dataset.cue
    void signal.offsetWidth
    signal.dataset.cue = 'active'
    cueTimer = setTimeout(() => {
      delete signal.dataset.cue
    }, reducedMotion.matches ? 900 : 1050)
  }

  function render() {
    const available = new Set(actions(state).map(action => action.id))
    for (const [index, tile] of tiles.entries()) {
      const kind = spec.tiles[index].kind
      const sealed = state.locked.includes(index)
      tile.dataset.hint = String(hinting && kind === trigger && available.has(index))
      tile.dataset.sealed = String(sealed)
      tile.dataset.empty = String(!state.board.includes(index))
      tile.disabled = !available.has(index)
      tile.setAttribute('aria-label', `${names[kind]}${sealed ? ', sealed' : ''}`)
    }
    for (const [index, slot] of slots.entries()) {
      const kind = spec.tiles[state.tray[index]]?.kind
      if (slot.dataset.kind === (kind || '')) continue
      slot.dataset.kind = kind || ''
      slot.replaceChildren(...(kind ? [part(kind)] : []))
      slot.setAttribute('aria-label', kind ? names[kind] : 'Empty slot')
    }
    signal.dataset.lit = String(state.locked.length === 0)
    signal.dataset.won = String(state.status === 'won')
    next.hidden = state.status !== 'won'
    sets.textContent = `${state.matches} / 4 sets`
  }

  function feedback(events) {
    if (state.status === 'won') return 'Harbor signal online · All four sets assembled'
    if (state.status === 'lost') return 'Workbench full · Reset to try again'
    if (events.some(event => event.type === 'unlock')) return 'Beacon lit · Sealed shutters released'
    if (events.some(event => event.type === 'match')) return 'Set assembled'
    return `${state.tray.length} of 5 workbench slots in use`
  }

  function pick(index, moveFocus) {
    const result = step(spec, state, { type: 'pick', id: index })
    if (!result.events.length) return
    state = result.state
    hinting = false
    render()
    status.textContent = feedback(result.events)
    if (moveFocus) focusTile(index)
  }

  function focusTile(after = -1) {
    const current = actions(state)
    const next = current.find(action => action.id > after) || current[0]
    const target = next ? tiles[next.id] : reset
    target.focus()
  }

  reset.addEventListener('click', () => {
    state = createState(spec)
    hinting = false
    render()
    status.textContent = 'Beacon dark · Three shutters sealed'
  })
  play.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    if (state.status === 'playing' && state.tray.length === 0 && state.matches === 0) {
      hinting = true
      render()
      status.textContent = `Your move · Tap the three glowing ${plural[trigger]} to light the beacon`
    }
    pulseSignal()
    const target = signal.querySelector('.signal-tile[data-hint="true"]')
    if (target) target.focus({ preventScroll: true })
    else focusTile()
  })
  reset.disabled = false
  render()
  status.textContent = 'Beacon dark · Three shutters sealed'
}

try {
  const response = await fetch('./night-market-replay.json')
  if (!response.ok) throw new Error('Replay could not load')
  const { spec } = await response.json()
  start(spec)
  // The asynchronous tile grid changes the scene height after native fragment scrolling.
  if (location.hash === '#signal') signal.scrollIntoView({ block: 'start' })
} catch {
  status.textContent = 'Station could not load. Open the recorded run in the case study.'
}
