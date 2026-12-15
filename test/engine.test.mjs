import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { actions, applyPatch, createState, step, verify } from '../site/engine.mjs'
import { exampleConcepts, fixtureDraft } from '../site/fixtures.mjs'
import { memoryContext } from '../site/memory.mjs'
import { evaluate } from '../live/evaluate.mjs'

const replay = JSON.parse(await readFile(new URL('../site/orchard-replay.json', import.meta.url)))
const pick = (spec, state, id) => step(spec, state, { type: 'pick', id })
const play = (spec, path) => path.reduce((state, id) => pick(spec, state, id).state, createState(spec))

test('recorded deadlock, one-rule patch and clear path reproduce from the saved replay', () => {
  assert.deepEqual(verify(replay.initial, replay.concept), replay.before)
  assert.equal(replay.before.checks.find(check => check.name === 'Clear path').status, 'fail')
  assert.deepEqual(applyPatch(replay.initial, replay.patch), replay.spec)
  assert.deepEqual(verify(replay.spec, replay.concept), replay.after)
  assert.equal(replay.after.passed, true)
  assert.equal(play(replay.spec, replay.after.solution).status, 'won')
})

test('same engine unlocks tiles, returns the oldest stray and applies both in one turn', () => {
  for (const concept of exampleConcepts) assert.equal(verify(fixtureDraft(concept), concept).passed, true)
  const unlock = fixtureDraft(exampleConcepts[0])
  const initial = createState(unlock)
  assert.strictEqual(pick(unlock, initial, 9).state, initial)
  const unlocked = play(unlock, [0, 5, 10])
  assert.deepEqual(unlocked.locked, [])
  assert.equal(actions(unlocked).some(action => action.id === 9), true)

  const rescue = fixtureDraft(exampleConcepts[1])
  const rescued = play(rescue, [0, 2, 1, 7, 8])
  assert.deepEqual(rescued.tray, [2])
  assert.equal(rescued.board.includes(0), true)

  const cascade = fixtureDraft(exampleConcepts[2])
  const both = pick(cascade, play(cascade, [0, 2, 4]), 11)
  assert.deepEqual(both.events.map(event => event.type), ['pick', 'match', 'unlock', 'returnOldest'])
})

test('invalid data fails closed and a full tray stops accepting actions', () => {
  const rescue = fixtureDraft(exampleConcepts[1])
  const lost = play(rescue, [0, 1, 2, 3, 4])
  assert.equal(lost.status, 'lost')
  assert.deepEqual(actions(lost), [])
  assert.strictEqual(pick(rescue, lost, 5).state, lost)
  assert.equal(verify({ ...rescue, script: 'untrusted' }, exampleConcepts[1]).passed, false)
  assert.throws(() => applyPatch(rescue, { ...replay.patch, rule: 2 }), /replace one existing rule/)
})

test('trial context respects provider, relevance and evaluation mode', () => {
  const input = { brief: 'Orchard fruit crates', criteria: 'Match three apples', concept: exampleConcepts[0] }
  const common = { source: 'vertex', brief: input.brief, criteria: input.criteria, behavior: 'unlock',
    at: '2026-12-13T00:00:00Z', verdict: 'rejected', reason: 'Keep the trigger accessible', validation: 'failed' }
  const notes = [
    { ...common, id: 'relevant' },
    { ...common, id: 'fixture', source: 'fixture' },
    { ...common, id: 'unrelated', brief: 'Polar research', criteria: 'Ice route', behavior: 'rescue' },
  ]
  assert.deepEqual(memoryContext(notes, input, 'on', 'vertex').map(note => note.id), ['relevant'])
  assert.deepEqual(memoryContext(notes, input, 'off', 'vertex'), [])
  assert.deepEqual(memoryContext(notes, input, 'full-context', 'vertex').map(note => note.id), ['relevant', 'unrelated'])
})

test('held-out smoke test executes each frozen case three times without model calls', async () => {
  const result = await evaluate()
  assert.equal(result.source, 'fixture')
  assert.equal(result.results.length, 9)
  assert.equal(result.totals.every(row => row.attempted === 3 && row.errors === 0 && row.promptTokens === null), true)
  assert.deepEqual(result.hurt, { on: [], fullContext: [] })
  assert.equal(result.results.some(row => !row.checks.lockCount), true)
})

test('bundled Vertex replay validates the repaired board and preserves the reviewed image', async () => {
  const saved = JSON.parse(await readFile(new URL('../site/night-market-replay.json', import.meta.url)))
  assert.equal(saved.source, 'vertex')
  assert.equal(saved.failureOrigin, 'controlled regression')
  assert.equal(verify(saved.initial, saved.concept).passed, false)
  assert.deepEqual(applyPatch(saved.initial, saved.patch), saved.spec)
  assert.deepEqual(verify(saved.spec, saved.concept), saved.after)
  assert.equal(play(saved.spec, saved.after.solution).status, 'won')
  const digest = data => createHash('sha256').update(data).digest('hex')
  assert.equal(digest(Buffer.from(saved.image.data, 'base64')), saved.referenceEvidence.generated.sha256)
  // The style reference image is not distributed; only its recorded fingerprint is checked.
  assert.match(saved.referenceEvidence.reference.sha256, /^[0-9a-f]{64}$/)
  assert.equal(saved.referenceEvidence.review.passed, true)
  assert.equal(saved.run.find(entry => entry.stage === 'Repair').tool, 'verify_current_prototype')
  assert.equal(saved.run.every(entry => entry.receipt.responseId), true)
})
