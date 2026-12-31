import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowLeft, ArrowRight, BookOpen, Check, ChevronDown, ChevronUp, FileText, ImagePlus, LoaderCircle, RotateCw, Sparkles, Trash2, UploadCloud, X } from 'lucide-react'
import { api, friendlyError } from '../lib/api'
import { useApp } from '../App'
import PageHeading from '../components/PageHeading'

const SUBJECTS = ['GS1', 'GS2', 'GS3', 'GS4', 'Essay', 'Optional']
const TARGETS = { 10: 150, 15: 250, 20: 300 }
const UPSC_TIPS = [
  'Strong answers address the directive before adding examples.',
  'A precise constitutional article can make an argument memorable.',
  'A short, balanced conclusion can leave a lasting impression.',
]

function countWords(value) {
  return (value.trim().match(/\b[\w'-]+\b/g) || []).length
}

async function prepareImage(file, rotation = 0) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const rotated = rotation % 180 !== 0
  const canvas = document.createElement('canvas')
  canvas.width = rotated ? height : width
  canvas.height = rotated ? width : height
  const context = canvas.getContext('2d')
  context.translate(canvas.width / 2, canvas.height / 2)
  context.rotate(rotation * Math.PI / 180)
  context.drawImage(bitmap, -width / 2, -height / 2, width, height)
  bitmap.close()
  let quality = 0.7
  let blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
  while (blob && blob.size > 950 * 1024 && quality > 0.25) {
    quality = Math.max(0.25, quality - 0.1)
    blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
  }
  if (!blob) throw new Error('This photo could not be prepared. Try another image.')
  return { blob, preview: URL.createObjectURL(blob) }
}

function wordTone(count, target) {
  const ratio = count / target
  if (ratio > 1.1) return 'over'
  if (ratio >= 0.75 && ratio <= 1.1) return 'good'
  return 'warn'
}

export default function EvaluatePage() {
  const navigate = useNavigate()
  const { notify, maxImages: MAX_IMAGES } = useApp()
  const [step, setStep] = useState(1)
  const [question, setQuestion] = useState('')
  const [marks, setMarks] = useState(10)
  const [subject, setSubject] = useState('GS1')
  const [reference, setReference] = useState('')
  const [mode, setMode] = useState('typed')
  const [answer, setAnswer] = useState('')
  const [pages, setPages] = useState([])
  const [transcript, setTranscript] = useState('')
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState(null)
  const [loadingStep, setLoadingStep] = useState(0)
  const fileInput = useRef(null)
  const cameraInput = useRef(null)
  const replaceInput = useRef(null)
  const [replaceTarget, setReplaceTarget] = useState(null)
  const [tipIndex, setTipIndex] = useState(0)
  const pagesRef = useRef(pages)
  pagesRef.current = pages
  useEffect(() => () => pagesRef.current.forEach((page) => URL.revokeObjectURL(page.preview)), [])
  const wordLimit = TARGETS[marks]
  const steps = ['Question', 'Answer', 'Review', 'Result']
  const wordCount = countWords(answer)

  function updatePage(id, changes) {
    setPages((current) => current.map((page) => page.id === id ? { ...page, ...changes } : page))
  }

  async function addFiles(files) {
    setError('')
    const accepted = []
    let validCount = pages.length
    for (const file of Array.from(files)) {
      if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) &&
        !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) {
        accepted.push(`${file.name}: choose a JPG, PNG, WebP, or HEIC image.`)
        continue
      }
      if (validCount >= MAX_IMAGES) {
        accepted.push(`${file.name}: you can add up to ${MAX_IMAGES} pages.`)
        continue
      }
      try {
        const prepared = await prepareImage(file)
        accepted.push({
          id: `${Date.now()}-${Math.random()}`,
          file: prepared.blob,
          name: file.name,
          preview: prepared.preview,
          before: file.size,
          after: prepared.blob.size,
          rotation: 0,
          status: 'queued',
          transcript: '',
          error: '',
        })
        validCount += 1
      } catch {
        accepted.push(`${file.name}: your browser could not read this image. Convert it to JPG or PNG and try again.`)
      }
    }
    const newPages = accepted.filter((item) => typeof item === 'object')
    setPages((current) => [...current, ...newPages].slice(0, MAX_IMAGES))
    const rejected = accepted.filter((item) => typeof item === 'string')
    if (rejected.length) setError(rejected.join(' '))
  }

  function removePage(page) {
    URL.revokeObjectURL(page.preview)
    setPages((current) => current.filter((item) => item.id !== page.id))
  }

  async function rotatePage(page) {
    try {
      const rotation = (page.rotation + 90) % 360
      const prepared = await prepareImage(page.file, 90)
      URL.revokeObjectURL(page.preview)
      updatePage(page.id, { file: prepared.blob, preview: prepared.preview, after: prepared.blob.size, rotation, status: 'queued', transcript: '' })
    } catch {
      setError('This page could not be rotated. Try another image.')
    }
  }

  async function replacePage(file) {
    const page = pages.find((item) => item.id === replaceTarget)
    setReplaceTarget(null)
    if (!page || !file) return
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) {
      updatePage(page.id, { error: 'Choose a JPG, PNG, WebP, or HEIC image.' })
      return
    }
    try {
      const prepared = await prepareImage(file)
      URL.revokeObjectURL(page.preview)
      updatePage(page.id, {
        file: prepared.blob, name: file.name, preview: prepared.preview,
        before: file.size, after: prepared.blob.size, rotation: 0,
        status: 'queued', transcript: '', error: '',
      })
    } catch {
      updatePage(page.id, { error: 'Your browser could not read this image. Convert it to JPG or PNG and try again.' })
    }
    if (replaceInput.current) replaceInput.current.value = ''
  }

  function reorder(from, to) {
    if (to < 0 || to >= pages.length || from === to) return
    setPages((current) => {
      const next = [...current]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return next
    })
  }

  async function transcribePages(retryOnly = false, force = false) {
    const working = pages.map((page) => ({ ...page }))
    const todo = working.filter((page) => force || (retryOnly ? page.status === 'failed' : page.status !== 'done'))
    if (!todo.length) {
      setTranscript(pages.map((page, index) => `--- Page ${index + 1} ---\n${page.transcript}`).join('\n\n'))
      setStep(3)
      return
    }
    setBusy(true)
    setError('')
    for (const page of todo) {
      const currentIndex = working.findIndex((item) => item.id === page.id)
      working[currentIndex] = { ...working[currentIndex], status: 'uploading', error: '' }
      setPages([...working])
      try {
        const form = new FormData()
        form.append('image', page.file, `page-${currentIndex + 1}.jpg`)
        form.append('page_number', String(currentIndex + 1))
        working[currentIndex] = { ...working[currentIndex], status: 'transcribing' }
        setPages([...working])
        const result = await api('/api/transcribe', { method: 'POST', body: form })
        working[currentIndex] = { ...working[currentIndex], status: 'done', transcript: result.transcript }
      } catch (reason) {
        working[currentIndex] = { ...working[currentIndex], status: 'failed', error: friendlyError(reason) }
      }
      setPages([...working])
    }
    setBusy(false)
    setPages(working)
    const failed = working.filter((page) => page.status === 'failed')
    if (failed.length) {
      setError(`${failed.length} page${failed.length === 1 ? '' : 's'} could not be transcribed. Retry only those pages below.`)
    } else {
      setTranscript(working.map((page, index) => `--- Page ${index + 1} ---\n${page.transcript}`).join('\n\n'))
      setStep(3)
    }
  }

  async function submitEvaluation(text, source) {
    if (!text.trim()) {
      setError('Please add your answer before continuing.')
      return
    }
    setBusy(true)
    setError('')
    setStep(4)
    setLoadingStep(0)
    const ticker = window.setInterval(() => {
      setLoadingStep((value) => Math.min(value + 1, 2))
      setTipIndex((value) => (value + 1) % UPSC_TIPS.length)
    }, 5000)
    try {
      const result = await api('/api/evaluate', {
        method: 'POST',
        body: JSON.stringify({
          question, marks, subject, answer_text: text, reference_points: reference || null, source, runs: 1,
        }),
      })
      notify('Your answer has been evaluated and saved.')
      navigate(`/result/${result.id}`)
    } catch (reason) {
      setError(friendlyError(reason))
      setStep(source === 'typed' ? 2 : 3)
    } finally {
      window.clearInterval(ticker)
      setBusy(false)
    }
  }

  function continueFromAnswer() {
    if (mode === 'typed') {
      void submitEvaluation(answer, 'typed')
    } else {
      void transcribePages()
    }
  }

  const onFiles = (event) => {
    void addFiles(event.target.files || [])
    event.target.value = ''
  }

  return (
    <>
      <PageHeading eyebrow="A LITTLE PRACTICE, A LOT OF PROGRESS" title="New evaluation" description="Get focused, honest feedback on your Mains answer." />
      <ol className="stepper" aria-label="Evaluation steps">
        {steps.map((title, index) => <li key={title} className={step === index + 1 ? 'active' : step > index + 1 ? 'done' : ''}><span className="step-dot">{step > index + 1 ? <Check size={13} /> : index + 1}</span><span>{title}</span></li>)}
      </ol>
      {step === 4 && busy ? (
        <section className="evaluation-loading card" aria-live="polite">
          <div className="loading-mark"><Sparkles size={29} /></div><p className="eyebrow">GIVE US A MOMENT</p><h2>Reading your answer carefully</h2>
          <p className="muted">A considered evaluation takes a little thought.</p>
          <div className="progress-track"><div className="progress-fill" style={{ width: `${28 + loadingStep * 30}%` }} /></div>
          {['Reading your answer', 'Checking against the rubric', 'Writing feedback'].map((label, index) => <div key={label} className={`loading-step ${index <= loadingStep ? 'active' : ''}`}>{index < loadingStep ? <Check size={17} /> : index === loadingStep ? <LoaderCircle size={17} className="mini-spinner" /> : <span className="step-dot" />}{label}</div>)}
          <p className="field-hint" style={{ marginTop: 16 }} aria-live="polite">{UPSC_TIPS[tipIndex]}</p>
          {error && <div className="inline-error">{error} <button className="button small secondary" onClick={() => { setStep(mode === 'typed' ? 2 : 3); setError('') }}>Return to answer</button></div>}
        </section>
      ) : <AnimatePresence mode="wait">
        <motion.section key={step} className="wizard-card card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: .18 }}>
          {step === 1 && <>
            <div className="wizard-title"><span className="wizard-icon"><BookOpen size={20} /></span><div><h2>Start with the question</h2><p>Set the context so your feedback is relevant and precise.</p></div></div>
            <div className="field"><label htmlFor="question">Question text</label><textarea id="question" className="textarea" value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={5000} placeholder="Paste or type the complete question…" /></div>
            <div className="mark-control field"><div><span className="field-label">Marks</span><span className="field-hint">Choose the question’s mark value.</span></div><div className="segmented" role="group" aria-label="Marks">{[10, 15, 20].map((value) => <button type="button" key={value} className={marks === value ? 'selected' : ''} onClick={() => setMarks(value)}>{value} marks</button>)}</div></div>
            <div className="field"><label htmlFor="subject">Subject</label><select id="subject" className="text-input" value={subject} onChange={(event) => setSubject(event.target.value)}>{SUBJECTS.map((item) => <option key={item}>{item}</option>)}</select></div>
            <details className="optional-details"><summary>Add reference points (optional)</summary><div className="field"><label htmlFor="reference">Key points or a reference answer</label><textarea id="reference" className="textarea" value={reference} onChange={(event) => setReference(event.target.value)} maxLength={10000} placeholder="Add the points you want your answer compared against…" /></div></details>
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="wizard-actions"><span /><button className="button primary" disabled={question.trim().length < 5} onClick={() => { setError(''); setStep(2) }}>Continue to answer <ArrowRight size={17} /></button></div>
          </>}
          {step === 2 && <>
            <div className="wizard-title"><span className="wizard-icon"><FileText size={20} /></span><div><h2>Your answer</h2><p>Type it here, or upload page photos for transcription.</p></div></div>
            <div className="field"><span className="field-label">Answer format</span><div className="segmented"><button className={mode === 'typed' ? 'selected' : ''} onClick={() => setMode('typed')}>Type answer</button><button className={mode === 'upload' ? 'selected' : ''} onClick={() => setMode('upload')}>Upload handwritten pages</button></div></div>
            {mode === 'typed' ? <div className="field"><label htmlFor="answer">Write your answer</label><textarea id="answer" className="textarea answer-text" value={answer} onChange={(event) => setAnswer(event.target.value)} maxLength={30000} placeholder="Begin with a crisp introduction, then address each part of the directive…" /><div className={`word-count-row ${wordTone(wordCount, wordLimit)}`}><span>{wordCount} words</span><strong>Target: about {wordLimit} words</strong></div></div> : <>
              <div className={`upload-zone ${dragging ? 'dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); void addFiles(event.dataTransfer.files) }}>
                <div className="upload-icon"><UploadCloud size={25} /></div><h3>Drop your answer pages here</h3><p>Clear, well-lit photos work best. JPG, PNG, WebP, or HEIC · up to {MAX_IMAGES} pages.</p>
                <div className="upload-actions"><button className="button secondary small" type="button" disabled={busy} onClick={() => fileInput.current?.click()}><ImagePlus size={15} />Choose files</button><button className="button secondary small" type="button" disabled={busy} onClick={() => cameraInput.current?.click()}><ImagePlus size={15} />Take photo</button></div>
                <input ref={fileInput} className="hidden-input" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple onChange={onFiles} disabled={busy} />
                <input ref={cameraInput} className="camera-input" type="file" accept="image/*" capture="environment" onChange={onFiles} disabled={busy} />
                <input ref={replaceInput} className="hidden-input" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" onChange={(event) => { void replacePage(event.target.files?.[0]); event.target.value = '' }} disabled={busy} />
              </div>
              {pages.length > 0 && <><div className="field-hint" style={{ marginTop: 14 }}>{pages.length} of {MAX_IMAGES} pages · drag to reorder, or use the arrow buttons</div><div className="page-grid" aria-label="Uploaded pages">
                {pages.map((page, index) => <div key={page.id} className="page-tile" draggable={!busy} onDragStart={(event) => event.dataTransfer.setData('text/plain', String(index))} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { if (!busy) reorder(Number(event.dataTransfer.getData('text/plain')), index) }}>
                  <button className="page-preview" type="button" onClick={() => setPreview(page.preview)} aria-label={`Preview page ${index + 1}`}><img src={page.preview} alt={`Uploaded answer page ${index + 1}`} /><span className="page-number">Page {index + 1}</span></button>
                  <button className="button ghost small replace-page" disabled={busy} onClick={() => { setReplaceTarget(page.id); replaceInput.current?.click() }}>Replace page</button>
                  <div className="tile-controls"><button className="reorder-button" onClick={() => reorder(index, index - 1)} aria-label={`Move page ${index + 1} up`} disabled={busy || index === 0}><ChevronUp size={16} /></button><span className="page-size">{(page.before / 1024).toFixed(0)} → {(page.after / 1024).toFixed(0)} KB</span><button className="reorder-button" onClick={() => reorder(index, index + 1)} aria-label={`Move page ${index + 1} down`} disabled={busy || index === pages.length - 1}><ChevronDown size={16} /></button><button className="reorder-button" onClick={() => void rotatePage(page)} aria-label={`Rotate page ${index + 1}`} disabled={busy}><RotateCw size={15} /></button><button className="reorder-button" onClick={() => removePage(page)} aria-label={`Remove page ${index + 1}`} disabled={busy}><Trash2 size={15} /></button></div>
                  <div style={{ marginTop: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span className={`status-chip ${page.status === 'failed' ? 'failed' : page.status === 'done' ? 'done' : ''}`}>{page.status === 'queued' ? 'Queued' : page.status === 'uploading' ? 'Uploading' : page.status === 'transcribing' ? 'Transcribing' : page.status === 'done' ? 'Done' : 'Failed'}</span>{page.status === 'failed' && <button className="button small ghost" onClick={() => void transcribePages(true)}>Retry</button>}</div>
                  {page.error && <p className="inline-error">{page.error}</p>}
                </div>)}
              </div><div className="progress-track" aria-label="Transcription progress"><div className="progress-fill" style={{ width: `${pages.filter((page) => page.status === 'done').length / pages.length * 100}%` }} /></div><p className="status-line" aria-live="polite">{pages.filter((page) => page.status === 'done').length} of {pages.length} pages transcribed</p></>}
            </>}
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="wizard-actions"><button className="button secondary" onClick={() => { setError(''); setStep(1) }}><ArrowLeft size={17} />Back</button><button className="button primary" disabled={busy || (mode === 'typed' ? !answer.trim() : !pages.length)} onClick={continueFromAnswer}>{busy ? <><span className="mini-spinner" />{mode === 'upload' ? 'Transcribing pages…' : 'Evaluating…'}</> : mode === 'upload' ? <>Transcribe pages <ArrowRight size={17} /></> : <>Evaluate answer <Sparkles size={16} /></>}</button></div>
          </>}
          {step === 3 && <>
            <div className="wizard-title"><span className="wizard-icon"><Check size={20} /></span><div><h2>Review your transcript</h2><p>Check the transcription, make edits, then ask for feedback.</p></div></div>
            <div className="field"><label htmlFor="transcript">Transcribed answer</label><textarea id="transcript" className="textarea answer-text" value={transcript} onChange={(event) => setTranscript(event.target.value)} maxLength={30000} /></div>
            <div className="word-count-row"><span>{countWords(transcript)} words</span><strong>Target: about {wordLimit} words</strong></div>
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="wizard-actions"><button className="button secondary" onClick={() => setStep(2)}><ArrowLeft size={17} />Back to pages</button><div className="action-group"><button className="button secondary" disabled={busy} onClick={() => { setPages((current) => current.map((page) => ({ ...page, status: 'queued' }))); void transcribePages(false, true) }}><RotateCw size={15} />Re-transcribe</button><button className="button primary" disabled={busy || !transcript.trim()} onClick={() => void submitEvaluation(transcript, 'handwritten')}>Confirm & evaluate <Sparkles size={16} /></button></div></div>
          </>}
        </motion.section>
      </AnimatePresence>}
      {preview && <div className="preview-modal" role="dialog" aria-modal="true" aria-label="Image preview" onClick={() => setPreview(null)}><button className="icon-button preview-close" onClick={() => setPreview(null)} aria-label="Close preview"><X /></button><img src={preview} alt="Full-size answer page preview" onClick={(event) => event.stopPropagation()} /></div>}
    </>
  )
}
