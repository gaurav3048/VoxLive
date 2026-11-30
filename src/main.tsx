import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'

type Lang = 'en-IN' | 'hi-IN' | 'ml-IN' | 'ta-IN' | 'bn-IN'
type Version = { number: number; transcript: string; metadata: { dates: string[]; locations: string[]; prices: string[]; instructions: string[] }; changeNote?: string; confirmedAt: string }
type Message = { id: string; language: Lang; audioUrl: string | null; expiresAt?: string | null; updatedAt: string; version: Version; history?: Version[]; availableTranslations: { language: string; source: string }[] }
declare global { interface Window { SpeechRecognition?: new () => SpeechRecognition; webkitSpeechRecognition?: new () => SpeechRecognition } }
interface SpeechRecognition extends EventTarget { lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void; abort(): void; onresult: ((e: SpeechRecognitionEvent) => void) | null; onerror: ((e: SpeechRecognitionErrorEvent) => void) | null; onend: (() => void) | null }
interface SpeechRecognitionEvent { results: { [index: number]: { [index: number]: { transcript: string; confidence?: number }; isFinal: boolean }; length: number }; resultIndex: number }
interface SpeechRecognitionErrorEvent { error: string }

const languages: { value: Lang; name: string; native: string }[] = [
  { value: 'en-IN', name: 'English', native: 'English' }, { value: 'hi-IN', name: 'Hindi', native: 'हिन्दी' }, { value: 'ml-IN', name: 'Malayalam', native: 'മലയാളം' }, { value: 'ta-IN', name: 'Tamil', native: 'தமிழ்' }, { value: 'bn-IN', name: 'Bengali', native: 'বাংলা' }
]
const api = async <T,>(url: string, init?: RequestInit): Promise<T> => { const r = await fetch(url, init); const body = await r.json().catch(() => ({})); if (!r.ok) throw new Error(body.error || 'Something went wrong.'); return body }
const speak = (text: string, language: string, onEnd?: () => void) => { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = language; u.rate = .92; u.onend = onEnd || null; speechSynthesis.speak(u) }
const format = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))

function Header({ onCreate }: { onCreate: () => void }) { return <header><a className="brand" href="/" onClick={e => { e.preventDefault(); history.pushState({}, '', '/'); location.reload() }}><span>◉</span> VoxLive</a><nav><a href="#how">How it works</a><a href="/m/namaste-weekend-demo">Try demo</a><button className="button small" onClick={onCreate}>Create message</button></nav></header> }
function LanguageSelect({ value, onChange }: { value: Lang; onChange: (v: Lang) => void }) { return <label className="select-label">Language<select value={value} onChange={e => onChange(e.target.value as Lang)}>{languages.map(l => <option key={l.value} value={l.value}>{l.name} — {l.native}</option>)}</select></label> }
function Wave({ active = false }: { active?: boolean }) { return <span className={`wave ${active ? 'playing' : ''}`} aria-label={active ? 'Audio active' : 'Audio idle'}>{[1,2,3,4,5,6,7,8,9].map(i => <i key={i} style={{ animationDelay: `${i * .08}s` }} />)}</span> }

function Recorder({ language, onReady, onRecordingChange }: { language: Lang; onReady: (transcript: string, blob?: Blob) => void; onRecordingChange: (recording: boolean) => void }) {
  const [state, setState] = useState<'idle'|'recording'|'paused'|'done'|'error'>('idle')
  const [text, setText] = useState(''); const textRef = useRef(''); const [interim, setInterim] = useState('')
  const [audioUrl, setAudioUrl] = useState(''); const audio = useRef<Blob>(); const [notice, setNotice] = useState('Your voice stays in this browser until you confirm publishing.')
  const media = useRef<MediaRecorder>(); const chunks = useRef<Blob[]>([]); const recognition = useRef<SpeechRecognition | null>(null); const listening = useRef(false); const restart = useRef(false)
  const updateText = (value: string) => { textRef.current = value; setText(value); onReady(value, audio.current) }
  useEffect(() => () => { restart.current = false; recognition.current?.abort(); media.current?.stream.getTracks().forEach(t => t.stop()) }, [])
  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl) }, [audioUrl])
  const beginRecognition = () => {
    const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Ctor) { setNotice('Speech recognition is unavailable. Record normally and type your transcript.'); return }
    if (listening.current) return
    const sr = new Ctor(); recognition.current = sr; listening.current = true; sr.lang = language; sr.continuous = true; sr.interimResults = true
    const committed = new Set<number>()
    sr.onresult = e => { let temporary = ''; for (let i = 0; i < e.results.length; i++) { const result = e.results[i]; if (result.isFinal) { if (!committed.has(i)) { committed.add(i); const segment = result[0].transcript.trim(); if (result[0].confidence != null && result[0].confidence > 0 && result[0].confidence < 0.6) setNotice('Some speech was unclear. Please repeat it or edit the transcript before confirming.'); if (segment) updateText([textRef.current.trim(), segment].filter(Boolean).join(' ')) } } else temporary += result[0].transcript } setInterim(temporary) }
    sr.onerror = e => { if (e.error !== 'aborted' && e.error !== 'no-speech') { restart.current = false; setNotice('Speech recognition stopped. Check the language and microphone permissions, then edit the transcript manually.') } }
    sr.onend = () => { if (recognition.current !== sr) return; listening.current = false; recognition.current = null; setInterim(''); if (restart.current) setTimeout(() => { if (restart.current && !listening.current) beginRecognition() }, 250) }
    try { sr.start() } catch { listening.current = false; recognition.current = null; setNotice('Speech recognition could not start. Type your transcript instead.') }
  }
  const start = async () => { if (media.current && media.current.state !== 'inactive') return; try { const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); audio.current = undefined; setAudioUrl(''); updateText(''); setInterim(''); chunks.current = []; const rec = new MediaRecorder(stream); media.current = rec; rec.ondataavailable = e => { if (e.data.size) chunks.current.push(e.data) }; rec.onstop = () => { stream.getTracks().forEach(t => t.stop()); audio.current = chunks.current.length ? new Blob(chunks.current, { type: rec.mimeType || 'audio/webm' }) : undefined; if (audio.current) setAudioUrl(URL.createObjectURL(audio.current)); onReady(textRef.current, audio.current); setState('done'); onRecordingChange(false) }; rec.start(300); onRecordingChange(true); restart.current = true; setState('recording'); setNotice('Listening and recording. Speak clearly and review the transcript.'); beginRecognition() } catch { onRecordingChange(false); setState('error'); setNotice('Microphone access failed. Check browser permission or type your transcript.') } }
  const stop = () => { restart.current = false; recognition.current?.stop(); if (media.current && media.current.state !== 'inactive') media.current.stop() }
  const pause = () => { restart.current = false; recognition.current?.stop(); media.current?.pause(); setState('paused'); setNotice('Recording paused.') }
  const resume = () => { media.current?.resume(); restart.current = true; if (!listening.current) beginRecognition(); setState('recording'); setNotice('Recording resumed.') }
  const retake = () => { audio.current = undefined; setAudioUrl(''); updateText(''); setInterim(''); setState('idle'); setNotice('Ready for a new recording.') }
  return <section className="recorder card"><div className="record-visual"><Wave active={state === 'recording'} /><button disabled={state === 'paused'} aria-label={state === 'recording' ? 'Stop recording' : 'Start recording'} className={`mic ${state === 'recording' ? 'recording' : ''}`} onClick={state === 'recording' ? stop : start}><span>{state === 'recording' ? '■' : '●'}</span></button><p>{state === 'recording' ? 'Recording' : state === 'paused' ? 'Paused' : 'Ready to listen'}</p></div><p className="hint">{notice}</p>{state === 'recording' && <div className="inline-actions"><button className="button ghost" onClick={pause}>Pause</button><button className="button danger" onClick={stop}>Stop & review</button></div>}{state === 'paused' && <div className="inline-actions"><button className="button" onClick={resume}>Resume</button><button className="button danger" onClick={stop}>Stop & review</button></div>}<label className="transcript-label">Editable transcript<textarea value={text} onChange={e => updateText(e.target.value)} placeholder="Your words will appear here, or type them manually…" rows={5} /></label>{interim && <p className="hint">Hearing: {interim}</p>}{audioUrl && <audio controls src={audioUrl} aria-label="Recording playback" />}{state !== 'recording' && state !== 'paused' && <button className="text-button" onClick={retake}>Retake / clear</button>}</section>
}

function Create({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [recording, setRecording] = useState(false); const [language, setLanguage] = useState<Lang>('hi-IN'); const [transcript, setTranscript] = useState(''); const [audio, setAudio] = useState<Blob>(); const [expiry, setExpiry] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [confirmed, setConfirmed] = useState(false)
  const confirm = () => { if (!transcript.trim()) return setError('Please record or type a transcript before confirming.'); speak(`Please confirm this message: ${transcript}.`, language, () => setConfirmed(true)); setConfirmed(true) }
  const save = async () => { try { setBusy(true); const form = new FormData(); form.append('language', language); form.append('transcript', transcript); if (expiry) form.append('expiresAt', new Date(expiry).toISOString()); if (audio) form.append('audio', audio, 'message.webm'); const data = await api<{ message: Message; editToken: string }>('/api/messages', { method: 'POST', body: form }); localStorage.setItem(`voxlive-edit-${data.message.id}`, data.editToken); onCreated(data.message.id) } catch (e) { setError(e instanceof Error ? e.message : 'Could not save message.') } finally { setBusy(false) } }
  return <div className="modal-backdrop" role="presentation"><main className="modal" role="dialog" aria-modal="true" aria-labelledby="create-title"><button className="close" onClick={onClose} aria-label="Close">×</button><p className="eyebrow">STEP 1 OF 3</p><h2 id="create-title">Create a living message</h2><p className="muted">Speak naturally. Review the transcript and the details we find before your message gets a permanent link.</p><LanguageSelect value={language} onChange={v => { setLanguage(v); setConfirmed(false) }} /><Recorder onRecordingChange={setRecording} language={language} onReady={(t,b) => { setTranscript(t); setAudio(b); setConfirmed(false) }} /><label className="transcript-label">Confirm or edit transcript<textarea value={transcript} onChange={e => { setTranscript(e.target.value); setConfirmed(false) }} rows={5} /></label><label className="expiry">Optional expiry<input type="datetime-local" value={expiry} onChange={e => setExpiry(e.target.value)} /></label>{transcript && <div className="metadata"><b>Detected details</b><span>{transcript.match(/\b\d{1,2}(?::\d{2})?\s?(?:AM|PM|a\.m\.|p\.m\.)\b/gi)?.join(', ') || 'Review dates, times and locations before confirming.'}</span></div>}{error && <p className="error">{error}</p>}<div className="modal-actions"><button className="button ghost" disabled={recording} onClick={confirm}>Read back & confirm</button><button className="button" disabled={!confirmed || busy || recording} onClick={save}>{busy ? 'Creating…' : 'Publish & get link'}</button></div></main></div>
}

function Dashboard() {
  const ids = [...new Set([...Object.keys(localStorage).filter(k => k.startsWith('voxlive-edit-')).map(k => k.slice('voxlive-edit-'.length)), ...JSON.parse(localStorage.getItem('voxlive-viewed') || '[]') as string[]])]
  const [items, setItems] = useState<Message[]>([])
  useEffect(() => { Promise.all(ids.map(id => api<Message>(`/api/messages/${id}`).catch(() => null))).then(all => setItems(all.filter((m): m is Message => m !== null))) }, [])
  if (!ids.length) return null
  return <section className="card" style={{marginBottom: 40}}><p className="eyebrow">YOUR MESSAGE DESK</p><h2>Messages on this browser</h2>{items.length ? items.map(m => <p key={m.id}><a className="text-button" href={`/m/${m.id}`}>{localStorage.getItem(`voxlive-edit-${m.id}`) ? 'Created' : 'Received'} · Version {m.version.number} · {m.version.transcript.slice(0, 90)}</a></p>) : <p>No available messages. Expired messages cannot be opened.</p>}</section>
}
function Home({ onCreate }: { onCreate: () => void }) { return <><Header onCreate={onCreate}/><main><section className="hero"><div><p className="eyebrow">VOICE-FIRST. ALWAYS CURRENT.</p><h1>Voice messages that <em>never</em> become outdated.</h1><p className="lead">Record a message once. Update the important details later. Everyone keeps the same link and hears the latest confirmed version.</p><div className="hero-actions"><button className="button" onClick={onCreate}>Start creating</button><a className="button ghost" href="/m/namaste-weekend-demo">Explore live demo</a></div><div className="trust"><span>● Confirmed by sender</span><span>● Permanent share link</span><span>● Built for five Indian languages</span></div></div><div className="hero-card"><div className="message-pill">LIVE MESSAGE <i>•</i> updated now</div><h3>Team meeting</h3><Wave active/><p>“The meeting is Sunday at 11 AM…”</p><div className="version"><span>V2</span><small>Saturday 9 AM → Sunday 11 AM</small></div></div></section><section className="dash-preview"><div><p className="eyebrow">YOUR MESSAGE DESK</p><h2>Every recipient hears the right thing.</h2><p className="muted">Create, share, correct and keep a transparent history—without asking people to hunt for a new attachment.</p></div><div className="stats"><article><b>01</b><span>Created messages</span></article><article><b>∞</b><span>Updates per link</span></article><article><b>5</b><span>Supported languages</span></article></div></section><Dashboard/><section id="how" className="steps"><article><strong>01</strong><h3>Speak naturally</h3><p>Record real audio with a transcript you can edit and confirm.</p></article><article><strong>02</strong><h3>Share one link</h3><p>Recipients can listen, read and choose their language—no account needed.</p></article><article><strong>03</strong><h3>Correct with confidence</h3><p>Publish a confirmed correction. The link stays put and history stays clear.</p></article></section></main><footer>VoxLive MVP · Confirm before publishing · <a href="/m/namaste-weekend-demo">Open Hindi demo</a></footer></> }

function Player({ message }: { message: Message }) { const player = useRef<HTMLAudioElement>(null); const [isPlaying,setIsPlaying]=useState(false); const toggle=()=> { if (!message.audioUrl) return speak(message.version.transcript, message.language); if (player.current?.paused) player.current.play(); else player.current?.pause() }; return <div className="player">{message.audioUrl && <audio ref={player} src={message.audioUrl} onPlay={()=>setIsPlaying(true)} onPause={()=>setIsPlaying(false)} onEnded={()=>setIsPlaying(false)}/>}<button className="play" onClick={toggle}>{isPlaying ? 'Ⅱ' : '▶'}</button><Wave active={isPlaying}/><span>{message.audioUrl ? 'Original voice recording' : 'No audio on this demo message — listen with voice output'}</span></div> }

function QuestionBox({ id, language }: { id: string; language: string }) { const [q,setQ]=useState(''); const [answer,setAnswer]=useState(''); const [busy,setBusy]=useState(false); const ask=async()=> { if(!q.trim())return; try {setBusy(true);const r=await api<{answer:string}>(`/api/messages/${id}/questions`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:q})});setAnswer(r.answer);speak(r.answer,language)}catch(e){setAnswer(e instanceof Error?e.message:'Unable to answer.')}finally{setBusy(false)}}; const voice=()=> { const Ctor=window.SpeechRecognition||window.webkitSpeechRecognition;if(!Ctor)return setAnswer('Voice questions are unavailable in this browser; type your question instead.');const sr=new Ctor();sr.lang=language;sr.onresult=e=>setQ(e.results[0][0].transcript);sr.onerror=()=>setAnswer('Could not hear that. Please type your question.');sr.start()};return <section className="question card"><p className="eyebrow">ASK ABOUT THIS MESSAGE</p><h3>Need a detail?</h3><div className="ask"><input value={q} onChange={e=>setQ(e.target.value)} placeholder="Ask a question about the latest update"/><button className="voice-mini" onClick={voice} aria-label="Ask with microphone">●</button><button className="button small" onClick={ask} disabled={busy}>{busy?'…':'Ask'}</button></div>{answer&&<div className="answer"><b>Answer</b><p>{answer}</p></div>}</section> }

function Diff({ before, after }: { before: string; after: string }) {
  const left = before.match(/\s+|[^\s]+/gu) || []
  const right = after.match(/\s+|[^\s]+/gu) || []
  if (left.length * right.length > 250000) return <p className="change"><del>{before}</del><br/><mark>{after}</mark></p>
  const table = Array.from({length: left.length + 1}, () => new Uint32Array(right.length + 1))
  for (let i = left.length - 1; i >= 0; i--) for (let j = right.length - 1; j >= 0; j--) table[i][j] = left[i] === right[j] ? 1 + table[i+1][j+1] : Math.max(table[i+1][j], table[i][j+1])
  const result: React.ReactNode[] = []; let i = 0; let j = 0; let key = 0
  while (i < left.length || j < right.length) {
    if (i < left.length && j < right.length && left[i] === right[j]) { result.push(left[i]); i++; j++ }
    else if (i < left.length && (j === right.length || table[i+1][j] >= table[i][j+1])) result.push(<del key={key++}>{left[i++]}</del>)
    else result.push(<mark key={key++}>{right[j++]}</mark>)
  }
  return <p className="change">{result}</p>
}
function UpdatePanel({ message, token, onPublished }: { message: Message; token: string; onPublished: () => void }) { const [instruction,setInstruction]=useState('');const [proposed,setProposed]=useState('');const [changes,setChanges]=useState('');const [manual,setManual]=useState(false);const [error,setError]=useState('');const correction=useRef<SpeechRecognition | null>(null); const voice=()=>{if(correction.current)return;const Ctor=window.SpeechRecognition||window.webkitSpeechRecognition;if(!Ctor){setError('Voice recognition unavailable. Type your correction.');return}const sr=new Ctor();correction.current=sr;sr.lang=message.language;sr.interimResults=false;sr.continuous=false;sr.onresult=e=>setInstruction(e.results[0][0].transcript);sr.onerror=()=>setError('Could not hear the correction. Please retry or type it.');sr.onend=()=>{correction.current=null};sr.start()};const propose=async()=>{try{setError('');const r=await api<{proposed:string;changes:string}>(`/api/messages/${message.id}/propose-update`,{method:'POST',headers:{'Content-Type':'application/json','x-edit-token':token},body:JSON.stringify({instruction,completeTranscript:manual?proposed:undefined})});setProposed(r.proposed);setChanges(r.changes)}catch(e){const m=e instanceof Error?e.message:'Unable to draft correction.';setError(m);if(m.includes('Provide the complete')){setManual(true);setProposed(message.version.transcript)}}}; const publish=async()=>{try{await api(`/api/messages/${message.id}/publish-update`,{method:'POST',headers:{'Content-Type':'application/json','x-edit-token':token},body:JSON.stringify({transcript:proposed,changeNote:changes})});onPublished()}catch(e){setError(e instanceof Error?e.message:'Unable to publish.')}};return <section className="update card"><p className="eyebrow">SENDER CONTROLS</p><h3>Update this message</h3><p className="muted">Describe a correction. Nothing changes until you confirm the revised text.</p><button className="button ghost" onClick={voice}>Speak correction</button><textarea value={instruction} onChange={e=>setInstruction(e.target.value)} placeholder="e.g. Change the meeting to Sunday at 11 AM." rows={3}/>{manual&&<textarea value={proposed} onChange={e=>setProposed(e.target.value)} placeholder="Enter the complete revised message" rows={5}/>}<button className="button ghost" onClick={propose}>{manual?'Review complete revision':'Propose correction'}</button>{proposed&&<div className="proposal"><b>Proposed revision</b><textarea value={proposed} onChange={e=>setProposed(e.target.value)} rows={5}/><p>Compare with current: {message.version.transcript}</p><Diff before={message.version.transcript} after={proposed}/><p>{changes}</p><button className="button" onClick={publish}>Confirm & publish update</button></div>}{error&&<p className="error">{error}</p>}</section> }

function PublicMessage({ id, onCreate }: { id: string; onCreate: () => void }) {
  const [message, setMessage] = useState<Message>()
  const [lang, setLang] = useState<Lang>('en-IN')
  const [translation, setTranslation] = useState('')
  const [source, setSource] = useState('')
  const [notice, setNotice] = useState('')
  const [status, setStatus] = useState('Loading translation…')
  const [updated, setUpdated] = useState(false)
  const [voiceError, setVoiceError] = useState('')
  const token = localStorage.getItem(`voxlive-edit-${id}`)
  const clientId = useMemo(() => { const existing = localStorage.getItem('voxlive-client'); if (existing) return existing; const value = crypto.randomUUID(); localStorage.setItem('voxlive-client', value); return value }, [])
  const load = async () => {
    try {
      const next = await api<Message>(`/api/messages/${id}`)
      setMessage(previous => { if (previous && next.version.number > previous.version.number) setUpdated(true); return next })
      setNotice('')
    } catch (e) { setMessage(undefined); setNotice(e instanceof Error ? e.message : 'Could not load message.') }
  }
  useEffect(() => {
    load()
    const events = new EventSource(`/api/messages/${id}/events`)
    events.addEventListener('update', () => { setUpdated(true); load() })
    const timer = setInterval(load, 10000)
    return () => { events.close(); clearInterval(timer) }
  }, [id])
  useEffect(() => {
    if (!message) return
    const controller = new AbortController()
    setTranslation(''); setSource(''); setVoiceError(''); setStatus('Loading translation…')
    api<{text: string | null; source: string; version: number; notice?: string}>(`/api/messages/${id}/translation/${lang}`, { signal: controller.signal })
      .then(r => { if (controller.signal.aborted || r.version !== message.version.number) return; setTranslation(r.text || ''); setSource(r.source); setStatus(r.notice || (r.source === 'original' ? 'Selected language is the original language.' : 'Translated text')) })
      .catch(e => { if (!controller.signal.aborted) setStatus(e.message || 'Translation is unavailable. Please retry.') })
    return () => controller.abort()
  }, [message?.version.number, lang, id])
  useEffect(() => {
    const viewed = JSON.parse(localStorage.getItem('voxlive-viewed') || '[]') as string[]
    localStorage.setItem('voxlive-viewed', JSON.stringify([...new Set([id, ...viewed])].slice(0, 50)))
    api<{acknowledgedVersion: number}>(`/api/messages/${id}/subscribe`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({clientId}) }).then(result => {
      api<Message>(`/api/messages/${id}`).then(current => { if (current.version.number > 1 && result.acknowledgedVersion < current.version.number) setUpdated(true) }).catch(() => {})
    }).catch(() => {})
  }, [id, clientId])
  const acknowledge = async () => {
    if (!message) return
    try { await api(`/api/messages/${id}/acknowledge`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({clientId,version:message.version.number}) }); setUpdated(false) }
    catch { setNotice('Could not save acknowledgement. Please retry.') }
  }
  const playTranslation = () => {
    if (!translation || !('speechSynthesis' in window)) { setVoiceError('Speech playback is unavailable.'); return }
    const voices = speechSynthesis.getVoices()
    const voice = voices.find(v => v.lang.toLowerCase() === lang.toLowerCase()) || voices.find(v => v.lang.toLowerCase().split('-')[0] === lang.toLowerCase().split('-')[0])
    if (!voice) { setVoiceError('No suitable voice is available for this language in your browser or device.'); return }
    setVoiceError(''); speechSynthesis.cancel(); const utterance = new SpeechSynthesisUtterance(translation); utterance.lang = lang; utterance.voice = voice; utterance.onerror = () => setVoiceError('Speech playback failed. Please retry.'); speechSynthesis.speak(utterance)
  }
  if (!message) return <><Header onCreate={onCreate}/><main className="loading">{notice || 'Loading your living message…'}</main></>
  return <><Header onCreate={onCreate}/><main className="message-page"><a className="back" href="/">← Back to VoxLive</a>
    {updated && <div className="update-banner"><b>New version available</b><span>The sender published a correction. You are viewing version {message.version.number}.</span><button onClick={acknowledge}>Acknowledge</button></div>}
    {notice && <p className="notice">{notice}</p>}
    <div className="message-grid"><article className="message-main"><div className="message-top"><div><p className="eyebrow">LIVING VOICE MESSAGE</p><h1>Latest confirmed update</h1></div><span className="badge">Version {message.version.number}</span></div>
    <p className="muted">Original language: {languages.find(l=>l.value===message.language)?.name || message.language} · Published {format(message.version.confirmedAt)}</p>
    {message.history?.[0] && <Diff before={message.history[0].transcript} after={message.version.transcript}/>}
    <Player message={message}/><p><b>Latest original transcript:</b> {message.version.transcript}</p>
    <section className="readout"><div className="readout-head"><h2>Translation</h2><LanguageSelect value={lang} onChange={setLang}/></div><p className="notice">{status}</p>{translation && <><p><b>{source === 'original' ? 'Original transcript' : source === 'seeded-demo' ? 'Preloaded demo translation' : 'AI translation'}</b></p><p>{translation}</p><button className="text-button" onClick={playTranslation}>Listen to generated speech</button></>}{voiceError && <p className="error">{voiceError}</p>}</section>
    <section className="details"><h3>Confirmed details</h3><div>{message.version.metadata.dates.map(x=><span key={x}>◷ {x}</span>)}{message.version.metadata.locations.map(x=><span key={x}>⌖ {x}</span>)}{message.version.metadata.instructions.map(x=><span key={x}>✓ {x}</span>)}{!Object.values(message.version.metadata).some(a=>a.length)&&<span>Review the transcript for details.</span>}</div></section><QuestionBox id={id} language={lang}/></article>
    <aside><section className="history card"><p className="eyebrow">MESSAGE HISTORY</p><h3>Always transparent</h3><ol><li className="current"><b>Version {message.version.number}</b><span>{message.version.changeNote || 'Latest confirmed message'}</span><time>{format(message.version.confirmedAt)}</time></li>{message.history?.map(v=><li key={v.number}><b>Version {v.number}</b><span>{v.changeNote || 'Original message'}</span><time>{format(v.confirmedAt)}</time><p>{v.transcript}</p><button className="text-button" onClick={()=>speak(v.transcript,message.language)}>Listen to this version</button></li>)}</ol></section>{token&&<UpdatePanel message={message} token={token} onPublished={load}/>}<section className="share card"><b>Same link, latest truth.</b><input readOnly value={location.href}/><button className="text-button" onClick={()=>navigator.clipboard.writeText(location.href)}>Copy share link</button></section></aside></div></main></>
}

function App() { const [creating,setCreating]=useState(false);const id=useMemo(()=>location.pathname.match(/^\/m\/([^/]+)/)?.[1],[location.pathname]);const navigate=(messageId:string)=>{history.pushState({},'',`/m/${messageId}`);location.reload()};return <>{id?<PublicMessage id={id} onCreate={()=>setCreating(true)}/>:<Home onCreate={()=>setCreating(true)}/>} {creating&&<Create onClose={()=>setCreating(false)} onCreated={navigate}/>}</> }
createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>)
