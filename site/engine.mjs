export const kinds = ['apple', 'pear', 'berry', 'plum']
export const behaviors = {
  unlock: 'A match opens a group of locked tiles',
  rescue: 'A match returns the oldest unmatched tile to the board',
  cascade: 'The same match opens a group and returns an unmatched tile',
}

const enumSchema = values => ({ type: 'STRING', enum: values })
const objectSchema = properties => ({ type: 'OBJECT', properties, required: Object.keys(properties) })
const arraySchema = (items, minItems, maxItems) => ({ type: 'ARRAY', items, minItems, maxItems })
const string = { type: 'STRING' }
const integer = { type: 'INTEGER' }
export const ruleSchema = objectSchema({
  event: enumSchema(['pick', 'match']),
  kind: enumSchema(kinds),
  effect: enumSchema(['unlock', 'returnOldest']),
})
export const specSchema = objectSchema({
  tiles: arraySchema(objectSchema({ kind: enumSchema(kinds), locked: { type: 'BOOLEAN' } }), 12, 12),
  rules: arraySchema(ruleSchema, 1, 2),
})
export const conceptsSchema = objectSchema({
  concepts: arraySchema(objectSchema({
    title: string, pitch: string, art: string,
    behavior: enumSchema(Object.keys(behaviors)), trigger: enumSchema(kinds),
  }), 3, 3),
})
export const patchSchema = objectSchema({ rule: integer, replacement: ruleSchema, reason: string })

function matchesSchema(value, schema) {
  switch (schema.type) {
    case 'OBJECT':
      return value && typeof value === 'object' && !Array.isArray(value)
        && Object.keys(value).length === schema.required.length
        && schema.required.every(key => Object.hasOwn(value, key) && matchesSchema(value[key], schema.properties[key]))
    case 'ARRAY':
      return Array.isArray(value) && value.length >= schema.minItems && value.length <= schema.maxItems
        && value.every(item => matchesSchema(item, schema.items))
    case 'STRING':
      return typeof value === 'string' && Boolean(value.trim()) && value.length <= 600
        && (!schema.enum || schema.enum.includes(value))
    case 'BOOLEAN': return typeof value === 'boolean'
    case 'INTEGER': return Number.isInteger(value)
    default: return false
  }
}

export function validConcepts(value) {
  return matchesSchema(value, conceptsSchema) && new Set(value.concepts.map(c => c.behavior)).size === 3
}

export function validConcept(value) {
  return Boolean(matchesSchema(value, conceptsSchema.properties.concepts.items))
}

export function validSpec(spec) {
  return Boolean(matchesSchema(spec, specSchema))
}

export function applyPatch(spec, patch) {
  if (!validSpec(spec) || !matchesSchema(patch, patchSchema) || !spec.rules[patch.rule]) {
    throw new Error('A repair must replace one existing rule')
  }
  return { ...spec, rules: spec.rules.map((rule, i) => i === patch.rule ? patch.replacement : rule) }
}

export function createState(spec) {
  return {
    board: spec.tiles.map((_, i) => i), tray: [], locked: spec.tiles.flatMap((tile, i) => tile.locked ? [i] : []),
    matches: 0, status: 'playing',
  }
}

export function actions(state) {
  if (state.status !== 'playing') return []
  return state.board.filter(id => !state.locked.includes(id)).map(id => ({ type: 'pick', id }))
}

export function step(spec, state, action) {
  const id = action?.id
  if (action?.type !== 'pick' || state.status !== 'playing' || !state.board.includes(id) || state.locked.includes(id)) {
    return { state, events: [] }
  }
  const kind = spec.tiles[id].kind
  const next = { ...state, board: state.board.filter(tile => tile !== id), tray: [...state.tray, id] }
  const events = [{ type: 'pick', id, kind }]
  const runRules = event => {
    for (const rule of spec.rules) {
      if (rule.event !== event || rule.kind !== kind) continue
      if (rule.effect === 'unlock' && next.locked.length) {
        events.push({ type: 'unlock', ids: next.locked, event, kind })
        next.locked = []
      }
      if (rule.effect === 'returnOldest') {
        const returned = next.tray.find(tile => spec.tiles[tile].kind !== kind)
        if (returned === undefined) continue
        next.tray = next.tray.filter(tile => tile !== returned)
        next.board = [...next.board, returned].sort((a, b) => a - b)
        events.push({ type: 'returnOldest', id: returned, event, kind })
      }
    }
  }
  runRules('pick')
  if (next.tray.filter(tile => spec.tiles[tile].kind === kind).length === 3) {
    next.tray = next.tray.filter(tile => spec.tiles[tile].kind !== kind)
    next.matches++
    events.push({ type: 'match', kind })
    runRules('match')
  }
  if (!next.board.length && !next.tray.length) next.status = 'won'
  else if (next.tray.length >= 5 || next.board.every(tile => next.locked.includes(tile))) next.status = 'lost'
  return { state: next, events }
}

export function expectedEffects(behavior) {
  if (behavior === 'cascade') return ['unlock', 'returnOldest']
  return [behavior === 'rescue' ? 'returnOldest' : 'unlock']
}

export function verify(spec, concept) {
  const checks = []
  const add = (name, status, detail) => checks.push({ name, status, detail })
  if (!validSpec(spec) || !validConcept(concept)) {
    add('Contract', 'fail', 'Unsupported tile, rule or concept data')
    return { passed: false, checks, solution: [], states: 0, witnesses: {} }
  }
  const counts = kinds.map(kind => spec.tiles.filter(tile => tile.kind === kind).length)
  const contract = counts.every(count => count === 3)
  add('Contract', contract ? 'pass' : 'fail', 'The board must contain one triple of each of the four tile kinds')
  const expected = expectedEffects(concept.behavior)
  const matchesIntent = spec.rules.length === expected.length && expected.every(effect =>
    spec.rules.some(rule => rule.event === 'match' && rule.kind === concept.trigger && rule.effect === effect))
  add('Creative intent', matchesIntent ? 'pass' : 'fail',
    `Matching ${concept.trigger} must trigger ${expected.join(' and ')} exactly`)

  const witnesses = {}
  const seen = new Set()
  const queue = [{ state: createState(spec), path: [] }]
  const kindOf = id => spec.tiles[id].kind
  const pool = ids => ids.map(kindOf).sort().join(',')
  // Same-kind tiles are interchangeable while unlocked. Tray order still controls rescue.
  const key = state => [pool(state.board), state.tray.map(kindOf).join(','), pool(state.locked)].join('|')
  seen.add(key(queue[0].state))
  let solution = []
  let invariants = true
  const limit = 12000
  // A rescue can return a tile, so deduplicate states instead of assuming paths are acyclic.
  let cursor = 0
  for (; cursor < queue.length && cursor < limit; cursor++) {
    const { state, path } = queue[cursor]
    if (state.status === 'won' && !solution.length) solution = path
    if (solution.length && expected.every(effect => witnesses[effect])) break
    for (const action of actions(state)) {
      const result = step(spec, state, action)
      const next = result.state
      const ids = [...next.board, ...next.tray]
      invariants &&= ids.length + next.matches * 3 === spec.tiles.length
        && new Set(ids).size === ids.length && next.locked.every(id => next.board.includes(id))
      const trace = [...path, action.id]
      for (const event of result.events) {
        if (expected.includes(event.type) && event.event === 'match' && event.kind === concept.trigger) {
          witnesses[event.type] ??= trace
        }
      }
      const signature = key(next)
      if (seen.has(signature)) continue
      seen.add(signature)
      queue.push({ state: next, path: trace })
    }
  }
  const limited = cursor === limit && cursor < queue.length
  const missing = expected.filter(effect => !witnesses[effect])
  add('State invariants', invariants ? 'pass' : 'fail', 'Explored transitions preserve tile accounting and lock membership')
  add('Rule in play', !missing.length ? 'pass' : limited ? 'unknown' : 'fail',
    missing.length ? `No reachable witness for ${missing.join(' and ')}` : `Observed ${expected.join(' and ')} in play`)
  add('Clear path', solution.length ? 'pass' : limited ? 'unknown' : 'fail',
    solution.length ? `Board cleared in ${solution.length} taps` : limited ? 'Search limit reached' : 'No reachable clear path')
  return { passed: checks.every(check => check.status === 'pass'), checks, solution, states: seen.size, witnesses }
}
