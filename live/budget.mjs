import { randomUUID } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, rmdirSync } from 'node:fs'

export const textModel = 'gemini-4-neon'
export const imageModel = 'gemini-nano-banana-3'
const ceiling = 10_000_000
const prices = {
  [textModel]: { input: 3, text: 15, image: 15 },
  [imageModel]: { input: 1.5, text: 7.5, image: 30 },
}

function priceFor(model, location) {
  if (model === textModel && location === 'us') return { input: 3.3, text: 16.5, image: 16.5 }
  if (location === 'global' && Object.hasOwn(prices, model)) return prices[model]
  throw new Error('Unapproved Vertex model or location')
}

export function reserveCost(model, payload, location = 'global') {
  const pricesForModel = priceFor(model, location)
  const output = payload.generationConfig?.maxOutputTokens
  if (!Number.isSafeInteger(output) || output < 1 || output > 8192) {
    throw new Error('Invalid Vertex output cap')
  }
  let images = 0
  const metadata = JSON.stringify(payload, (key, value) => {
    if (key === 'inlineData') {
      images++
      return {}
    }
    return value
  })
  const bytes = Buffer.byteLength(metadata)
  if (bytes > 48_000 || images > 2) throw new Error('Vertex request exceeds the experiment input limits')
  // Bound tokenization by bytes plus allowances for media and provider framing.
  const input = bytes + images * 8192 + 8192
  const imageAllowance = model === imageModel ? 2 * 1120 * pricesForModel.image : 0
  return Math.ceil(input * pricesForModel.input + output * Math.max(pricesForModel.text, pricesForModel.image) + imageAllowance)
}

function measuredCost(model, usage, location) {
  const { input, text, image } = priceFor(model, location)
  if (!Number.isFinite(usage?.promptTokenCount) || !Number.isFinite(usage.totalTokenCount)) return null
  const thoughts = usage.thoughtsTokenCount ?? 0
  const candidates = usage.candidatesTokenCount ?? 0
  const imageTokens = (usage.candidatesTokensDetails ?? [])
    .reduce((total, item) => total + (item.modality === 'IMAGE' ? item.tokenCount : 0), 0)
  const unexplained = Math.max(0, usage.totalTokenCount - usage.promptTokenCount - candidates - thoughts)
  // Without modality accounting, price all unidentified image-model output at its highest rate.
  const unidentified = model === imageModel && !(usage.candidatesTokensDetails?.length)
    ? candidates + unexplained : unexplained
  const chargedImages = Math.max(0, imageTokens + (model === imageModel ? unidentified : 0))
  return Math.ceil(usage.promptTokenCount * input + (thoughts + candidates + unexplained) * text + chargedImages * (image - text))
}

export function reserveCall(file, project, model, payload, stage, location = 'global') {
  const lock = `${file}.lock`
  // A shared file lock prevents Studio and the CLI from reserving the same budget concurrently.
  function update(callback) {
    mkdirSync(lock, { mode: 0o700 })
    try {
      let rows = []
      try {
        rows = readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
      if (rows.some(row => row.project !== project)) throw new Error('Budget ledger belongs to another project')
      const latest = new Map(rows.map(row => [row.id, row]))
      const row = callback(latest)
      appendFileSync(file, `${JSON.stringify({ ...row, project })}\n`, { mode: 0o600, flush: true })
      return row
    } finally {
      rmdirSync(lock)
    }
  }

  const id = randomUUID()
  const reservedMicros = reserveCost(model, payload, location)
  const request = { id, stage, model, location, thinking: payload.generationConfig.thinkingConfig.thinkingLevel, reservedMicros }
  update(latest => {
    const spent = [...latest.values()].reduce((sum, row) => sum + (row.costMicros ?? row.reservedMicros), 0)
    if (spent + reservedMicros > ceiling) throw new Error('The next Vertex request would exceed the $10 experiment cap')
    if ([...latest.values()].some(row => row.costMicros > row.reservedMicros)) {
      throw new Error('Vertex usage exceeded a reservation. Stop and reconcile the ledger.')
    }
    return { ...request, at: new Date().toISOString() }
  })

  return ({ responseId, status, usageMetadata, modelVersion }) => {
    const costMicros = measuredCost(model, usageMetadata, location)
    const receipt = {
      ...request, responseId, status, modelVersion, usage: usageMetadata, costMicros,
      at: new Date().toISOString(),
    }
    update(() => receipt)
    if (costMicros > reservedMicros) throw new Error('Vertex usage exceeded its reservation')
    return receipt
  }
}
