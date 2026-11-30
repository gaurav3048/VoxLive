import assert from 'node:assert/strict'
import http from 'node:http'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'

let calls = 0
const mock = http.createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  const input = JSON.parse(body)
  calls++
  assert.equal(req.headers['x-goog-api-key'], 'mock-test-key')
  assert.match(req.url, /:generateContent$/)
  const instruction = input.systemInstruction.parts[0].text
  const prompt = input.contents[0].parts[0].text
  const language = instruction.match(/into (\w+)/)?.[1]
  if (language === 'Tamil') { res.writeHead(503); res.end('mock provider failure'); return }
  const text = language ? `[MOCK ${language}] ${prompt}` : instruction.startsWith('Revise') ? '[MOCK revision] Sunday at 11 AM' : '[MOCK answer] Sunday at 11 AM'
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }))
})
mock.listen(0, '127.0.0.1')
await once(mock, 'listening')
const mockPort = mock.address().port
const db = `file:/tmp/voxlive-translation-test-${process.pid}.db`
const env = { ...process.env, DATABASE_URL: db, PORT: '38787', NODE_ENV: 'test', GEMINI_API_KEY: 'mock-test-key', GEMINI_BASE_URL: `http://127.0.0.1:${mockPort}/v1beta` }
const setup = spawnSync('./node_modules/.bin/prisma', ['db', 'push', '--skip-generate'], { env, encoding: 'utf8' })
if (setup.status !== 0) throw new Error(setup.stderr || setup.stdout)
const server = spawn('./node_modules/.bin/tsx', ['server/index.ts'], { env, stdio: 'inherit' })
const base = 'http://127.0.0.1:38787'
try {
  let ready = false
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/api/health')).ok) { ready = true; break } } catch {} await new Promise(resolve => setTimeout(resolve, 100)) }
  assert.ok(ready, 'test server started')
  const call = async (path, options) => { const response = await fetch(base + path, options); return { response, data: await response.json() } }
  const form = new FormData(); form.set('language', 'hi-IN'); form.set('transcript', 'शनिवार सुबह 9 बजे बैठक है।')
  const created = await call('/api/messages', { method: 'POST', body: form })
  assert.equal(created.response.status, 201)
  const path = `/api/messages/${created.data.message.id}`
  const ml = await call(path + '/translation/ml-IN')
  assert.match(ml.data.text, /^\[MOCK Malayalam\]/); assert.equal(ml.data.version, 1); assert.equal(calls, 1)
  await call(path + '/translation/ml-IN'); assert.equal(calls, 1, 'cached same version and language')
  const en = await call(path + '/translation/en-IN'); assert.match(en.data.text, /^\[MOCK English\]/); assert.equal(calls, 2)
  const failed = await call(path + '/translation/ta-IN'); assert.equal(failed.response.status, 503); assert.match(failed.data.error, /unavailable/); assert.equal(calls, 3)
  const update = await call(path + '/publish-update', { method: 'POST', headers: { 'content-type': 'application/json', 'x-edit-token': created.data.editToken }, body: JSON.stringify({ transcript: 'रविवार सुबह 11 बजे बैठक है।' }) })
  assert.equal(update.data.history[0].number, 1)
  const fresh = await call(path + '/translation/ml-IN'); assert.equal(fresh.data.version, 2); assert.match(fresh.data.text, /11/); assert.equal(calls, 4, 'new version calls provider')
  const proposal = await call(path + '/propose-update', { method: 'POST', headers: { 'content-type': 'application/json', 'x-edit-token': created.data.editToken }, body: JSON.stringify({ instruction: 'Change time to 11 AM' }) }); assert.match(proposal.data.proposed, /^\[MOCK revision\]/); assert.equal(proposal.data.aiAssisted, true)
  const answer = await call(path + '/questions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: 'When?' }) }); assert.match(answer.data.answer, /^\[MOCK answer\]/); assert.equal(answer.data.source, 'gemini')
  const clientId = 'test-recipient-12345'
  await call(path + '/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientId }) })
  await call(path + '/acknowledge', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientId, version: 2 }) })
  const sub = await call(path + '/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientId }) })
  assert.equal(sub.data.acknowledgedVersion, 2)
  console.log('Mock-provider integration passed: Malayalam, English, versioned cache, revision history and stored acknowledgement. No real translation was tested.')
} finally { server.kill(); mock.close() }
