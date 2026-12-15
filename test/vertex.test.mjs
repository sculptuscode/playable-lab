import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { exampleConcepts, exampleBrief, exampleCriteria, fixtureDraft } from '../site/fixtures.mjs'
import { verify } from '../site/engine.mjs'
import { art, draft, ideas, repair } from '../live/vertex.mjs'

test('Vertex adapter validates structured responses, executes the real verifier tool and applies reference art', async t => {
  const concept = exampleConcepts[0]
  const input = { brief: exampleBrief, criteria: exampleCriteria, concept }
  const broken = fixtureDraft(concept, true)
  const requests = []
  const png = { mimeType: 'image/png', data: 'aW1hZ2U=' }
  const usageMetadata = { promptTokenCount: 100, candidatesTokenCount: 20, thoughtsTokenCount: 10, totalTokenCount: 130 }
  const structured = data => ({ responseId: 'mock-response', usageMetadata, candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(data) }] } }] })
  const responses = [
    structured({ concepts: exampleConcepts }), structured(broken),
    { candidates: [{ content: { role: 'model', parts: [{ thoughtSignature: 'mock-signature', functionCall: { name: 'verify_current_prototype', id: 'mock-call' } }] } }] },
    structured({ rule: 0, replacement: { ...broken.rules[0], kind: 'apple' }, reason: 'Bind unlock to available apples' }),
    `data: ${JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ inlineData: png }] } }], usageMetadata })}\n\n`,
    structured({ referenceMatch: true, readableBoard: true, cleanScene: true, summary: 'Palette and center match' }),
  ]
  t.mock.method(globalThis, 'fetch', (url, options) => {
    requests.push({ url, payload: JSON.parse(options.body) })
    const response = responses.shift()
    return typeof response === 'string' ? new Response(response) : Response.json(response)
  })
  const original = { ...process.env }
  const dir = mkdtempSync(join(tmpdir(), 'demo-a-test-'))
  const ledger = join(dir, 'budget.jsonl')
  process.env.DEMO_A_BUDGET_FILE = ledger
  process.env.DEMO_A_CREDIT_CHECKED = '1'
  t.after(() => {
    for (const key of ['DEMO_A_ALLOW_VERTEX', 'DEMO_A_ACCESS_TOKEN', 'GOOGLE_CLOUD_PROJECT', 'DEMO_A_BUDGET_FILE', 'DEMO_A_CREDIT_CHECKED']) {
      if (original[key] === undefined) delete process.env[key]
      else process.env[key] = original[key]
    }
    rmSync(dir, { recursive: true, force: true })
  })
  process.env.DEMO_A_ALLOW_VERTEX = '0'
  process.env.DEMO_A_ACCESS_TOKEN = 'offline-test-token'
  process.env.GOOGLE_CLOUD_PROJECT = 'offline-test'
  await assert.rejects(draft(input), /checked billing account/)
  assert.equal(requests.length, 0)
  process.env.DEMO_A_ALLOW_VERTEX = '1'
  assert.equal((await ideas(input)).data.concepts.length, 3)
  assert.deepEqual((await draft(input)).data, broken)
  await assert.rejects(art(broken, concept, png, input.criteria), /Verify the mechanics/)
  assert.equal(requests.length, 2)

  const fixed = await repair(broken, concept, 'No clear path')
  assert.equal(fixed.tool, 'verify_current_prototype')
  assert.equal(verify(fixed.spec, concept).passed, true)
  const finish = await art(fixed.spec, concept, png, input.criteria)
  assert.deepEqual(finish.image, png)
  assert.equal(finish.referenceEvidence.review.passed, true)
  assert.equal(finish.referenceEvidence.reference.sha256, finish.referenceEvidence.generated.sha256)
  assert.equal(finish.referenceEvidence.receipt.costMicros, 750)
  assert.equal(responses.length, 0)

  assert.equal(requests[0].payload.generationConfig.responseMimeType, 'application/json')
  assert.equal(requests[1].payload.generationConfig.responseSchema.type, 'OBJECT')
  assert.equal(requests[2].payload.toolConfig.functionCallingConfig.mode, 'ANY')
  assert.equal(requests[0].payload.generationConfig.thinkingConfig.thinkingLevel, 'HIGH')
  assert.equal(requests[1].payload.generationConfig.thinkingConfig.thinkingLevel, 'MEDIUM')
  assert.equal(requests[3].payload.contents[1].parts[0].thoughtSignature, 'mock-signature')
  assert.equal(requests[3].payload.contents[2].parts[0].functionResponse.id, 'mock-call')
  assert.equal(requests[3].payload.contents[2].parts[0].functionResponse.response.passed, false)
  assert.match(requests[4].url, /:streamGenerateContent/)
  assert.deepEqual(requests[4].payload.contents[0].parts[0].inlineData, png)
  assert.equal(requests[4].payload.generationConfig.thinkingConfig.thinkingLevel, 'MEDIUM')
  assert.equal(requests[5].payload.contents[0].parts.filter(part => part.inlineData).length, 2)
  const events = readFileSync(ledger, 'utf8').trim().split('\n').map(JSON.parse)
  assert.equal(events.length, 12)
  assert.equal(events.filter(event => event.costMicros === 750).length, 4)
})

test('budget reservations persist and refuse a call past the shared ceiling', async () => {
  const { reserveCall, textModel } = await import('../live/budget.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'demo-a-cap-'))
  const ledger = join(dir, 'budget.jsonl')
  const payload = { generationConfig: { maxOutputTokens: 8192, thinkingConfig: { thinkingLevel: 'HIGH' } } }
  try {
    let accepted = 0
    for (; accepted < 200; accepted++) {
      try {
        reserveCall(ledger, 'offline-test', textModel, payload, 'Concepts')
      } catch (error) {
        assert.match(error.message, /exceed the \$10 experiment cap/)
        break
      }
    }
    assert.ok(accepted > 0 && accepted < 200)
    const rows = readFileSync(ledger, 'utf8').trim().split('\n').map(JSON.parse)
    assert.equal(rows.length, accepted)
    assert.ok(rows.reduce((sum, row) => sum + row.reservedMicros, 0) <= 10_000_000)
    assert.throws(() => reserveCall(ledger, 'another-project', textModel, payload, 'Concepts'), /another project/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
