import assert from 'node:assert/strict'
const base = process.env.BASE_URL || 'http://localhost:3000'
const call = async (path, options) => { const response = await fetch(base + path, options); return { response, data: await response.json() } }
const form = new FormData()
form.set('language', 'hi-IN')
form.set('transcript', 'The meeting is on Saturday at 9 AM. Please bring identification.')
form.set('audio', new Blob(['test audio'], { type: 'audio/webm' }), 'test.webm')
const created = await call('/api/messages', { method: 'POST', body: form })
assert.equal(created.response.status, 201)
const { id } = created.data.message
const token = created.data.editToken
const path = `/api/messages/${id}`
const audio = await fetch(base + created.data.message.audioUrl)
assert.equal(await audio.text(), 'test audio')
const headers = { 'Content-Type': 'application/json' }
const updatedText = 'The meeting is on Sunday at 11 AM. Please bring identification.'
const body = JSON.stringify({ transcript: updatedText })
assert.equal((await call(`${path}/publish-update`, { method: 'POST', headers, body })).response.status, 403)
const events = await fetch(base + `${path}/events`)
const reader = events.body.getReader()
const published = await call(`${path}/publish-update`, { method: 'POST', headers: { ...headers, 'x-edit-token': token }, body })
assert.equal(published.response.status, 200)
assert.equal(published.data.version.transcript, updatedText)
assert.match(published.data.history[0].transcript, /Saturday at 9 AM/)
const event = await reader.read()
assert.match(new TextDecoder().decode(event.value), /event: update/)
await reader.cancel()
const read = await call(path)
assert.equal(read.data.version.transcript, updatedText)
const translation = await call(`${path}/translation/en-IN`)
assert.equal(translation.data.translated, false)
assert.match(translation.data.notice, /unavailable/i)
console.log(`API flow passed: ${id}; original audio, sender authorization, update event, same link, history, and no-key fallback`)
