import { expectedEffects } from './engine.mjs'

export const exampleBrief = 'Create a tactile, one-thumb playable for a cozy orchard game. Make the payoff feel like opening a fresh crate of fruit.'
export const exampleCriteria = 'Teach matching in one sentence. Make the first special effect visible. Keep all controls usable with one thumb.'
export const exampleConcepts = [
  { title: 'Orchard Sort', pitch: 'Match three apples to open the rest of the harvest crate.', art: 'An orchard packing table with clay fruit, leaf green and honeyed light.', behavior: 'unlock', trigger: 'apple' },
  { title: 'Second Pick', pitch: 'Match three pears to send the oldest stray fruit back for another chance.', art: 'A blue enamel sorting table and ripe summer fruit.', behavior: 'rescue', trigger: 'pear' },
  { title: 'Market Rush', pitch: 'Match three berries to open the crate and send a stray fruit back to the board.', art: 'A lively market stall with berry red and warm ochre.', behavior: 'cascade', trigger: 'berry' },
]

export function fixtureDraft(concept, broken = false) {
  const order = ['apple', 'pear', 'berry', 'plum', 'berry', 'apple', 'plum', 'pear', 'pear', 'plum', 'apple', 'berry']
  const effects = expectedEffects(concept.behavior)
  return {
    tiles: order.map((kind, i) => ({ kind, locked: effects.includes('unlock') && kind !== concept.trigger && i >= 9 })),
    rules: effects.map(effect => ({
      event: 'match',
      kind: broken && effect === 'unlock' ? order.find(kind => kind !== concept.trigger && order.lastIndexOf(kind) >= 9) : concept.trigger,
      effect,
    })),
  }
}
