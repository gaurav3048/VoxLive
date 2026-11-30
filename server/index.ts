import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import multer from 'multer'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { generateText, translateText } from './translation.js'

const prisma = new PrismaClient()
const app = express()
const port = Number(process.env.PORT || 8787)
const uploadDir = path.resolve('uploads')
fs.mkdirSync(uploadDir, { recursive: true })
const upload = multer({ storage: multer.diskStorage({ destination: uploadDir, filename: (_r, f, cb) => cb(null, `${crypto.randomUUID()}${path.extname(f.originalname) || '.webm'}`) }), limits: { fileSize: 12 * 1024 * 1024 }, fileFilter: (_r, f, cb) => cb(null, /^audio\/(webm|ogg|mpeg|mp4|wav)/.test(f.mimetype)) })
const clients = new Map<string, Set<express.Response>>()
const languages: Record<string, string> = { 'en-IN': 'English', 'en-US': 'English', 'hi-IN': 'Hindi', 'ml-IN': 'Malayalam', 'ta-IN': 'Tamil', 'bn-IN': 'Bengali' }
const tokenHash = (value: string) => crypto.createHash('sha256').update(value).digest('hex')
const safeEqual = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))
const publicUrl = (id: string) => `/m/${id}`

app.use(cors())
app.use(express.json({ limit: '1mb' }))
app.use('/api/messages/:publicId', async (req, res, next) => { try { const message = await prisma.message.findUnique({ where: { publicId: req.params.publicId } }); if (message?.expiresAt && message.expiresAt <= new Date()) return res.status(410).json({ error: 'This message has expired.', expired: true }); next() } catch (e) { next(e) } })
app.get('/api/messages/:publicId/audio', async (req, res, next) => { try { const message = await prisma.message.findUnique({ where: { publicId: req.params.publicId } }); if (!message?.audioPath) return res.status(404).end(); res.set('Cache-Control', 'no-store'); res.sendFile(path.join(uploadDir, message.audioPath)) } catch (e) { next(e) } })

function extractMetadata(text: string) {
  const dates = text.match(/\b(?:today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?)\b/gi) || []
  const times = text.match(/\b\d{1,2}(?::\d{2})?\s?(?:a\.?m\.?|p\.?m\.?|AM|PM)\b/g) || []
  const prices = text.match(/(?:₹|\$|€|£)\s?\d+(?:[.,]\d{2})?|\b\d+\s?(?:rupees|dollars)\b/gi) || []
  const locations = text.match(/\b(?:at|in|near)\s+([A-Z][\w\s'-]{2,35})/g)?.map(x => x.replace(/^(at|in|near)\s+/i, '')) || []
  const instructions = text.split(/(?<=[.!?])\s+/).filter(s => /\b(?:please|bring|remember|must|do not|don't|kindly)\b/i.test(s))
  return { dates: [...dates, ...times], locations, prices, instructions }
}
function changes(previous: string, next: string) {
  if (previous === next) return 'No text changes.'
  const before = new Set(previous.split(/\s+/).map(x => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean))
  const after = new Set(next.split(/\s+/).map(x => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean))
  const removed = [...before].filter(x => !after.has(x)).slice(0, 8)
  const added = [...after].filter(x => !before.has(x)).slice(0, 8)
  return `${removed.length ? `Removed: ${removed.join(', ')}.` : ''} ${added.length ? `Added: ${added.join(', ')}.` : ''}`.trim()
}
function emitUpdate(publicId: string, payload: unknown) {
  for (const res of clients.get(publicId) || []) res.write(`event: update\ndata: ${JSON.stringify(payload)}\n\n`)
}
async function serialize(messageId: string, includeHistory = false) {
  const message = await prisma.message.findUniqueOrThrow({ where: { id: messageId }, include: { versions: { orderBy: { number: 'desc' } }, translations: true } })
  const latest = message.versions[0]
  return { id: message.publicId, language: message.language, audioUrl: message.audioPath ? `/api/messages/${message.publicId}/audio` : null, expiresAt: message.expiresAt, createdAt: message.createdAt, updatedAt: message.updatedAt, version: { number: latest.number, transcript: latest.transcript, metadata: JSON.parse(latest.metadata), changeNote: latest.changeNote, confirmedAt: latest.confirmedAt }, history: includeHistory ? message.versions.slice(1).map(v => ({ number: v.number, transcript: v.transcript, metadata: JSON.parse(v.metadata), changeNote: v.changeNote, confirmedAt: v.confirmedAt })) : undefined, availableTranslations: message.translations.map(t => ({ language: t.language, source: t.source })) }
}
async function owns(publicId: string, candidate: unknown) {
  if (typeof candidate !== 'string' || !candidate) return false
  const message = await prisma.message.findUnique({ where: { publicId } })
  return !!message && safeEqual(message.editTokenHash, tokenHash(candidate))
}

app.get('/api/health', (_req, res) => res.json({ ok: true }))
app.get('/api/languages', (_req, res) => res.json(languages))
app.get('/api/messages/:publicId', async (req, res, next) => { try {
  const msg = await prisma.message.findUnique({ where: { publicId: req.params.publicId } })
  if (!msg) return res.status(404).json({ error: 'Message not found.' })
  if (msg.expiresAt && msg.expiresAt < new Date()) return res.status(410).json({ error: 'This message has expired.', expired: true })
  res.json(await serialize(msg.id, true))
} catch (e) { next(e) } })
app.get('/api/messages/:publicId/events', async (req, res) => {
  const message = await prisma.message.findUnique({ where: { publicId: req.params.publicId } }); if (!message) return res.status(404).end()
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' }); res.flushHeaders()
  const group = clients.get(message.publicId) || new Set(); group.add(res); clients.set(message.publicId, group)
  req.on('close', () => { group.delete(res); if (!group.size) clients.delete(message.publicId) })
})
app.post('/api/messages/:publicId/subscribe', async (req, res, next) => { try {
  const data = z.object({ clientId: z.string().min(8).max(100) }).parse(req.body)
  const message = await prisma.message.findUnique({ where: { publicId: req.params.publicId } }); if (!message) return res.status(404).json({ error: 'Message not found.' })
  const subscription = await prisma.recipientSubscription.upsert({ where: { messageId_clientId: { messageId: message.id, clientId: data.clientId } }, update: {}, create: { messageId: message.id, clientId: data.clientId } })
  res.json({ acknowledgedVersion: subscription.acknowledgedVersion })
} catch (e) { next(e) } })
app.post('/api/messages/:publicId/acknowledge', async (req, res, next) => { try {
  const data = z.object({ clientId: z.string().min(8).max(100), version: z.number().int().positive() }).parse(req.body)
  const message = await prisma.message.findUnique({ where: { publicId: req.params.publicId }, include: { versions: { orderBy: { number: 'desc' }, take: 1 } } })
  if (!message) return res.status(404).json({ error: 'Message not found.' })
  if (data.version > message.versions[0].number) return res.status(400).json({ error: 'Version does not exist.' })
  const subscription = await prisma.recipientSubscription.upsert({ where: { messageId_clientId: { messageId: message.id, clientId: data.clientId } }, create: { messageId: message.id, clientId: data.clientId, acknowledgedVersion: data.version }, update: { acknowledgedVersion: data.version } })
  res.json({ acknowledgedVersion: subscription.acknowledgedVersion })
} catch (e) { next(e) } })
app.post('/api/messages', upload.single('audio'), async (req, res, next) => { try {
  const data = z.object({ language: z.string().refine(x => x in languages), transcript: z.string().trim().min(3).max(5000), expiresAt: z.string().datetime().optional().refine(x => !x || new Date(x) > new Date(), 'Expiry must be in the future.') }).parse(req.body)
  const editToken = crypto.randomBytes(32).toString('base64url')
  const message = await prisma.message.create({ data: { publicId: crypto.randomBytes(9).toString('base64url'), editTokenHash: tokenHash(editToken), language: data.language, audioPath: req.file?.filename, expiresAt: data.expiresAt ? new Date(data.expiresAt) : null, versions: { create: { number: 1, transcript: data.transcript.trim(), metadata: JSON.stringify(extractMetadata(data.transcript)), changeNote: 'Original confirmed message' } } } })
  res.status(201).json({ message: await serialize(message.id), editToken, sharePath: publicUrl(message.publicId) })
} catch (e) { if (req.file) fs.unlink(req.file.path, () => {}); next(e) } })
app.post('/api/messages/:publicId/propose-update', async (req, res, next) => { try {
  if (!await owns(req.params.publicId, req.header('x-edit-token'))) return res.status(403).json({ error: 'Sender permission is required.' })
  const data = z.object({ instruction: z.string().min(3).max(1200), completeTranscript: z.string().max(5000).optional() }).parse(req.body)
  const message = await prisma.message.findUniqueOrThrow({ where: { publicId: req.params.publicId }, include: { versions: { orderBy: { number: 'desc' }, take: 1 } } })
  let proposed = data.completeTranscript?.trim()
  if (!proposed && process.env.GEMINI_API_KEY?.trim()) {
    try { proposed = await generateText('Revise the message only according to the correction. Preserve every unrelated detail. Return only the revised message.', `Current: ${message.versions[0].transcript}\nCorrection: ${data.instruction}`) }
    catch (error) { console.error('Gemini revision failed:', error instanceof Error ? error.message : 'Unknown error') }
  }
  if (!proposed) return res.status(422).json({ error: 'AI revision is unavailable. Provide the complete revised message for confirmation.', requiresManualTranscript: true })
  res.json({ current: message.versions[0].transcript, proposed, changes: changes(message.versions[0].transcript, proposed), aiAssisted: !data.completeTranscript && Boolean(process.env.GEMINI_API_KEY?.trim()) })
} catch (e) { next(e) } })
app.post('/api/messages/:publicId/publish-update', async (req, res, next) => { try {
  if (!await owns(req.params.publicId, req.header('x-edit-token'))) return res.status(403).json({ error: 'Sender permission is required.' })
  const data = z.object({ transcript: z.string().min(3).max(5000), changeNote: z.string().max(1000).optional() }).parse(req.body)
  const message = await prisma.message.findUniqueOrThrow({ where: { publicId: req.params.publicId }, include: { versions: { orderBy: { number: 'desc' }, take: 1 } } })
  const note = data.changeNote || changes(message.versions[0].transcript, data.transcript)
  await prisma.messageVersion.create({ data: { messageId: message.id, number: message.versions[0].number + 1, transcript: data.transcript.trim(), metadata: JSON.stringify(extractMetadata(data.transcript)), changeNote: note } })
  const result = await serialize(message.id, true); emitUpdate(message.publicId, { version: result.version.number, changeNote: note }); res.json(result)
} catch (e) { next(e) } })
app.get('/api/messages/:publicId/translation/:language', async (req, res, next) => { try {
  const target = languages[req.params.language]; if (!target) return res.status(400).json({ error: 'Unsupported language.' })
  const message = await prisma.message.findUnique({ where: { publicId: req.params.publicId }, include: { versions: { orderBy: { number: 'desc' }, take: 1 } } }); if (!message) return res.status(404).json({ error: 'Message not found.' })
  const version = message.versions[0]
  if (target === languages[message.language]) return res.json({ text: version.transcript, version: version.number, source: 'original', translated: false })
  const language = req.params.language === 'en-IN' && message.publicId === 'namaste-weekend-demo' && version.number === 1 ? 'en-US' : req.params.language
  const cached = await prisma.translation.findUnique({ where: { messageId_version_language: { messageId: message.id, version: version.number, language } } })
  if (cached) return res.json({ text: cached.content, version: version.number, source: cached.source, translated: true, notice: cached.source === 'seeded-demo' ? 'Preloaded demo translation.' : undefined })
  if (!process.env.GEMINI_API_KEY?.trim()) return res.json({ text: null, version: version.number, source: 'unavailable', translated: false, notice: 'Translation is unavailable. The server has no Gemini API key configured.' })
  let text: string
  try { text = await translateText(version.transcript, target) } catch (error) { console.error('Translation provider failed:', error instanceof Error ? error.message : 'Unknown error'); return res.status(503).json({ error: 'Gemini translation is unavailable. Check the API key, model access and quota, then retry.' }) }
  await prisma.translation.upsert({ where: { messageId_version_language: { messageId: message.id, version: version.number, language: req.params.language } }, update: { content: text, source: 'gemini' }, create: { messageId: message.id, version: version.number, language: req.params.language, content: text, source: 'gemini' } })
  const current = await prisma.messageVersion.findFirst({ where: { messageId: message.id }, orderBy: { number: 'desc' } })
  if (current?.number !== version.number) return res.status(409).json({ error: 'The message changed while translating. Please retry.' })
  res.json({ text, version: version.number, source: 'gemini', translated: true })
} catch (e) { next(e) } })
app.post('/api/messages/:publicId/questions', async (req, res, next) => { try {
  const data = z.object({ question: z.string().min(2).max(1000) }).parse(req.body); const message = await prisma.message.findUnique({ where: { publicId: req.params.publicId }, include: { versions: { orderBy: { number: 'desc' }, take: 1 } } }); if (!message) return res.status(404).json({ error: 'Message not found.' })
  const latest = message.versions[0].transcript
  if (process.env.GEMINI_API_KEY?.trim()) { try { const answer = await generateText('Answer only using the confirmed message. If absent, say it is not specified.', `Confirmed message:\n${latest}\n\nQuestion: ${data.question}`); return res.json({ answer, source: 'gemini' }) } catch (error) { console.error('Gemini question failed:', error instanceof Error ? error.message : 'Unknown error'); return res.status(503).json({ error: 'Gemini is unavailable. Please retry.' }) } }
  const meta = extractMetadata(latest); res.json({ answer: `Demo mode: I can only repeat details confirmed in the latest message: ${[...meta.dates, ...meta.locations, ...meta.instructions].join('; ') || 'no structured details were detected'}. Add a Gemini API key for natural-language question answering.`, source: 'demo' })
} catch (e) { next(e) } })
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => { const msg = err instanceof z.ZodError ? err.issues[0]?.message : err instanceof Error ? err.message : 'Unexpected error'; console.error(err); res.status(400).json({ error: msg }) })
if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve('dist')
  app.use(express.static(dist))
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')))
}
app.listen(port, () => console.log(`VoxLive API running on http://localhost:${port}`))
