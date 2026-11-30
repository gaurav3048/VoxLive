const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta'

export async function generateText(instruction: string, input: string): Promise<string> {
  const key = process.env.GEMINI_API_KEY?.trim()
  if (!key) throw new Error('Gemini API key not configured')
  const model = process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite'
  if (!/^[a-zA-Z0-9._-]+$/.test(model)) throw new Error('Invalid Gemini model name')
  const base = process.env.GEMINI_BASE_URL || DEFAULT_BASE_URL
  const response = await fetch(`${base}/models/${model}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: instruction }] }, contents: [{ role: 'user', parts: [{ text: input }] }], generationConfig: { temperature: 0 } }),
    signal: AbortSignal.timeout(30000)
  })
  if (!response.ok) throw new Error(`Gemini request failed (HTTP ${response.status})`)
  const data = await response.json() as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] }
  const result = data.candidates?.[0]?.content?.parts?.filter(part => !part.thought).map(part => part.text || '').join('').trim()
  if (!result) throw new Error('Gemini returned no usable text')
  return result
}

export async function translateText(text: string, target: string): Promise<string> {
  const result = await generateText(`Translate accurately into ${target}. Preserve names and numbers. Return only the translated text.`, text)
  if (result === text.trim()) throw new Error('The translation provider returned the original text unchanged')
  return result
}
