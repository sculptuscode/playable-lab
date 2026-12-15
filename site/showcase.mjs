import { actions, createState, step } from './engine.mjs'

const names = { apple: 'Copper coil', pear: 'Amber lens', berry: 'Silver prism', plum: 'Blue shutter' }
const finishes = { apple: 'coil', pear: 'lens', berry: 'prism', plum: 'shutter' }
const signal = document.querySelector('#signal')
const board = document.querySelector('#signal-board')
const tray = document.querySelector('#signal-tray')
const status = document.querySelector('#signal-status')
const sets = document.querySelector('#sets')
const reset = document.querySelector('#reset-signal')
const play = document.querySelector('#play')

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

  function render() {
    const available = new Set(actions(state).map(action => action.id))
    for (const [index, tile] of tiles.entries()) {
      const kind = spec.tiles[index].kind
      const sealed = state.locked.includes(index)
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
    render()
    status.textContent = 'Beacon dark · Three shutters sealed'
  })
  play.addEventListener('click', event => {
    event.preventDefault()
    focusTile()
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
} catch {
  status.textContent = 'Station could not load. Open the recorded run in the case study.'
}
