import { PrismaClient } from '@prisma/client'
import crypto from 'node:crypto'
const prisma = new PrismaClient()
const hash = (value: string) => crypto.createHash('sha256').update(value).digest('hex')
async function main() {
  const publicId = 'namaste-weekend-demo'
  const token = 'seed-demo-not-an-edit-link'
  const existing = await prisma.message.findUnique({ where: { publicId } })
  if (existing) return
  const message = await prisma.message.create({ data: { publicId, editTokenHash: hash(token), language: 'hi-IN', versions: { create: { number: 1, transcript: 'नमस्ते! हमारी टीम मीटिंग शनिवार सुबह 9 बजे कम्युनिटी हॉल में है। कृपया अपनी पहचान पत्र साथ लाएँ।', metadata: JSON.stringify({ dates: ['Saturday, 9:00 AM'], locations: ['Community Hall'], instructions: ['Bring your identity card'] }), changeNote: 'Original confirmed message' } } } })
  await prisma.translation.createMany({ data: [
    { messageId: message.id, language: 'en-US', content: 'Hello! Our team meeting is on Saturday at 9:00 AM in the Community Hall. Please bring your identity card.', source: 'seeded-demo' },
    { messageId: message.id, language: 'ta-IN', content: 'வணக்கம்! எங்கள் குழு கூட்டம் சனிக்கிழமை காலை 9 மணிக்கு சமூக அரங்கில் நடைபெறும். உங்கள் அடையாள அட்டையை கொண்டு வாருங்கள்.', source: 'seeded-demo' },
    { messageId: message.id, language: 'bn-IN', content: 'নমস্কার! আমাদের দলের সভা শনিবার সকাল ৯টায় কমিউনিটি হলে। অনুগ্রহ করে পরিচয়পত্র আনবেন।', source: 'seeded-demo' }
  ] })
}
main().finally(() => prisma.$disconnect())
