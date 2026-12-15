import { behaviors } from './engine.mjs'

const tokens = text => new Set(text.toLowerCase().match(/[a-z]{3,}/g) ?? [])

export function validRecord(record) {
  return record && ['fixture', 'vertex'].includes(record.source)
    && Object.hasOwn(behaviors, record.behavior)
    && ['approved', 'rejected'].includes(record.verdict)
    && typeof record.reason === 'string' && record.reason.trim() && record.reason.length <= 400
    && typeof record.brief === 'string' && record.brief.length <= 1200
    && typeof record.criteria === 'string' && record.criteria.length <= 800
    && ['passed', 'failed'].includes(record.validation)
    && typeof record.id === 'string' && record.id.length <= 80
    && typeof record.at === 'string' && Number.isFinite(Date.parse(record.at))
}

export function memoryContext(records, input, mode, source) {
  if (mode === 'off') return []
  const recent = records.filter(record => validRecord(record) && record.source === source).slice(-12)
  if (mode === 'full-context') return recent
  const query = tokens(`${input.brief} ${input.criteria}`)
  return recent.map(record => ({
    record,
    score: [...tokens(`${record.brief} ${record.criteria}`)].filter(word => query.has(word)).length
      + (record.behavior === input.concept?.behavior ? 4 : 0),
  })).filter(item => item.score >= 4).reverse().sort((a, b) => b.score - a.score)
    .slice(0, 2).map(item => item.record)
}
