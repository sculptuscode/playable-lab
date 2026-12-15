import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { setTimeout } from 'node:timers/promises'
import { cases } from './held-out.mjs'
import { createState, step, verify } from '../site/engine.mjs'
import { fixtureDraft } from '../site/fixtures.mjs'
import { memoryContext, validRecord } from '../site/memory.mjs'
import { draft, textModel, vertexEnabled } from './vertex.mjs'

const modes = ['off', 'on', 'full-context']

export function score(testCase, spec) {
  const report = verify(spec, testCase.concept)
  const { expected } = testCase
  const locked = spec.tiles.filter(tile => tile.locked)
  const path = report.witnesses[expected.witness] ?? []
  let state = createState(spec)
  let simultaneous = false
  for (const id of path) {
    const result = step(spec, state, { type: 'pick', id })
    state = result.state
    simultaneous ||= ['unlock', 'returnOldest'].every(effect => result.events.some(event => event.type === effect))
  }
  const checks = {
    mechanical: report.passed,
    lockCount: locked.length >= expected.minimumLocked && locked.length <= (expected.maximumLocked ?? Infinity),
    reservedKinds: (expected.lockedKinds ?? []).every(kind => locked.some(tile => tile.kind === kind)),
    witnessed: path.length > 0,
    simultaneous: !expected.simultaneous || simultaneous,
  }
  return { passed: Object.values(checks).every(Boolean), checks, validation: report.checks }
}

export async function evaluate({ live = false, records = [], prior } = {}) {
  if (live && !vertexEnabled()) throw new Error('Vertex evaluation requires separately approved Vertex access')
  const source = live ? 'vertex' : 'fixture'
  const normalize = value => value.trim().toLowerCase().replace(/\s+/g, ' ')
  const holdouts = new Set(cases.map(testCase => normalize(testCase.brief)))
  const training = records.filter(record => validRecord(record) && record.source === source
    && !holdouts.has(normalize(record.brief))).slice(-12)
  if (live && (training.length < 3 || !cases.some(testCase => {
    const selected = memoryContext(training, testCase, 'on', source)
    return selected.length > 0 && selected.length < training.length
  }))) {
    throw new Error('Supply at least three real Vertex trial notes from separate briefs, including relevant notes')
  }
  const location = live ? process.env.DEMO_A_NEON_LOCATION || 'global' : undefined
  const trainingIds = training.map(record => record.id)
  if (prior && (!live || prior.source !== source || prior.model !== textModel || prior.location !== location
    || JSON.stringify(prior.trainingIds) !== JSON.stringify(trainingIds) || !Array.isArray(prior.results))) {
    throw new Error('Resume requires the same model, endpoint and trial notes as the original comparison')
  }
  const results = []
  let requested = false
  for (const [index, testCase] of cases.entries()) {
    // Rotate request order across examples. Each condition gets one draft with the same settings.
    for (const mode of [...modes.slice(index), ...modes.slice(0, index)]) {
      const existing = prior?.results.find(row => row.case === testCase.id && row.mode === mode && row.receipt && !row.error)
      if (existing) {
        results.push(existing)
        continue
      }
      if (live && requested) await setTimeout(prior ? 45_000 : 30_000)
      requested = true
      const started = performance.now()
      try {
        const input = { ...testCase, records: training }
        const generated = live ? await draft(input, mode) : {
          data: fixtureDraft(testCase.concept),
          memoryIds: memoryContext(training, input, mode, source).map(record => record.id),
        }
        results.push({
          case: testCase.id, mode, ...score(testCase, generated.data), spec: generated.data,
          model: generated.model, inputCharacters: generated.inputCharacters, usage: generated.usage, receipt: generated.receipt,
          memoryIds: generated.memoryIds, latencyMs: Math.round(performance.now() - started),
        })
      } catch (error) {
        results.push({ case: testCase.id, mode, error: error.message, latencyMs: Math.round(performance.now() - started) })
        if (live && (/Vertex .* HTTP (?:400|401|403|404)\b/.test(error.message) || /budget|experiment cap|reservation/i.test(error.message))) {
          return { source, model: textModel, location, trainingIds, stopped: error.message, results }
        }
      }
    }
  }
  const totals = modes.map(mode => {
    const rows = results.filter(result => result.mode === mode)
    const sum = metric => rows.every(row => Number.isFinite(row.usage?.[metric]))
      ? rows.reduce((total, row) => total + row.usage[metric], 0) : null
    return { mode, passed: rows.filter(row => row.passed).length, attempted: rows.length,
      errors: rows.filter(row => row.error).length, promptTokens: sum('promptTokenCount'), outputTokens: sum('candidatesTokenCount'),
      thoughtTokens: sum('thoughtsTokenCount'), totalTokens: sum('totalTokenCount') }
  })
  const againstOff = (mode, worse) => cases.map(testCase => testCase.id).filter(id => {
    const off = results.find(row => row.case === id && row.mode === 'off')
    const other = results.find(row => row.case === id && row.mode === mode)
    return !off.error && !other.error && off.passed === worse && other.passed !== worse
  })
  return {
    source, model: live ? textModel : 'deterministic fixture', location, createdAt: new Date().toISOString(),
    trainingIds, totals, results,
    helped: { on: againstOff('on', false), fullContext: againstOff('full-context', false) },
    hurt: { on: againstOff('on', true), fullContext: againstOff('full-context', true) },
    interpretation: live ? 'First-draft mechanical comparison. Creative quality was not rated.' : 'Harness smoke test. Fixture outputs ignore memory; these scores do not estimate model performance.',
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [mode, notesPath, outputPath, priorPath] = process.argv.slice(2)
    if (mode && mode !== '--vertex') throw new Error('Use node live/evaluate.mjs for the offline smoke test')
    if (mode && (!notesPath || !outputPath)) throw new Error('Usage: node live/evaluate.mjs --vertex trial-notes.json result.json [prior-result.json]')
    const records = notesPath ? JSON.parse(await readFile(notesPath, 'utf8')) : []
    if (!Array.isArray(records)) throw new Error('Trial notes must be an exported array')
    const prior = priorPath ? JSON.parse(await readFile(priorPath, 'utf8')) : undefined
    if (outputPath) await writeFile(outputPath, '', { flag: 'wx' })
    const result = await evaluate({ live: mode === '--vertex', records, prior })
    const output = JSON.stringify(result, null, 2) + '\n'
    if (outputPath) await writeFile(outputPath, output)
    else console.log(output.trimEnd())
    if (result.results.some(row => row.error)) process.exitCode = 1
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
