import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowLeft, Check, Clipboard, Printer, RotateCcw } from 'lucide-react'
import { PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer } from 'recharts'
import { api, friendlyError } from '../lib/api'
import { useApp } from '../App'

const LABELS = {
  directive_adherence: 'Directive adherence',
  introduction: 'Introduction',
  content_accuracy: 'Content & accuracy',
  multidimensionality: 'Multidimensionality',
  structure_presentation: 'Structure & presentation',
  conclusion: 'Conclusion',
  language_word_limit: 'Language & word limit',
}
const SHORT = {
  directive_adherence: 'Directive', introduction: 'Intro', content_accuracy: 'Content',
  multidimensionality: 'Dimensions', structure_presentation: 'Structure',
  conclusion: 'Conclusion', language_word_limit: 'Language',
}
const TIPS = {
  directive_adherence: 'Underline the directive and answer it explicitly.',
  introduction: 'Open with a definition, context, or sharp insight.',
  content_accuracy: 'Use one precise example or credible data point.',
  multidimensionality: 'Consider one additional stakeholder or perspective.',
  structure_presentation: 'Use signposted headings to guide the examiner.',
  conclusion: 'End with a balanced, actionable way forward.',
  language_word_limit: 'Prefer crisp, direct sentences within the word limit.',
}

function verdict(percent) {
  if (percent >= 60) return { text: 'Strong response', color: 'var(--green)', soft: 'var(--green-soft)' }
  if (percent >= 40) return { text: 'Decent foundation', color: 'var(--amber)', soft: 'var(--amber-soft)' }
  return { text: 'Needs more work', color: 'var(--rose)', soft: 'var(--rose-soft)' }
}

function CopyPanel({ title, text }) {
  const { notify } = useApp()
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(text || '')
      setCopied(true)
      notify('Copied to clipboard.')
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      notify('Could not copy automatically. Please select and copy the text.', 'error')
    }
  }
  return <section className="card copy-panel"><div className="page-heading" style={{ marginBottom: 12 }}><h3>{title}</h3><button className="button secondary small copy-button no-print" onClick={copy}>{copied ? <Check size={14} /> : <Clipboard size={14} />}{copied ? 'Copied' : 'Copy'}</button></div><div className="model-copy">{text || 'No text provided.'}</div></section>
}

function CountUp({ value }) {
  const [display, setDisplay] = useState(0)
  const reduceMotion = useReducedMotion()
  useEffect(() => {
    if (reduceMotion) {
      setDisplay(value)
      return undefined
    }
    const start = performance.now()
    const duration = 850
    let frame
    const tick = (now) => {
      const progress = Math.min((now - start) / duration, 1)
      setDisplay(value * progress)
      if (progress < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [value, reduceMotion])
  return <motion.div className="score-value">{display.toFixed(1).replace(/\.0$/, '')}</motion.div>
}

export default function ResultPage() {
  const { id } = useParams()
  const { notify } = useApp()
  const [evaluation, setEvaluation] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    api(`/api/evaluations/${id}`).then((data) => { if (active) setEvaluation(data) })
      .catch((reason) => { if (active) setError(friendlyError(reason)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [id])
  const chartData = useMemo(() => evaluation ? Object.entries(evaluation.dimension_scores || {}).map(([key, item]) => ({
    dimension: SHORT[key] || key, score: item.max ? Math.round(item.score / item.max * 100) : 0,
  })) : [], [evaluation])

  if (loading) return <section className="card evaluation-loading"><span className="mini-spinner" /><p className="muted">Opening your feedback…</p></section>
  if (error || !evaluation) return <section className="card empty-state"><h2>We couldn’t open this evaluation.</h2><p>{error || 'It may have been removed.'}</p><Link className="button primary" to="/history">Back to history</Link></section>
  const percent = evaluation.max_marks ? evaluation.total_score / evaluation.max_marks * 100 : 0
  const scoreStyle = verdict(percent)
  const feedbackText = [
    evaluation.question,
    `Score: ${evaluation.total_score}/${evaluation.max_marks}`,
    evaluation.overall_feedback,
    ...Object.entries(evaluation.dimension_scores || {}).map(([key, item]) => `${LABELS[key] || key}: ${item.score}/${item.max}. ${item.comment}`),
    `Strengths:\n${(evaluation.strengths || []).map((item) => `- ${item}`).join('\n')}`,
    `Gaps:\n${(evaluation.gaps || []).map((item) => `- ${item}`).join('\n')}`,
    `Missing points:\n${(evaluation.missing_points || []).map((item) => `- ${item}`).join('\n')}`,
    `Missing examples or data:\n${(evaluation.missing_examples_or_data || []).map((item) => `- ${item}`).join('\n')}`,
    `Priority to improve: ${evaluation.one_priority_to_improve}`,
    `Model introduction: ${evaluation.model_introduction}`,
    `Model conclusion: ${evaluation.model_conclusion}`,
  ].join('\n\n')
  const date = new Date(evaluation.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
  return (
    <article>
      <div className="result-actions no-print">
        <Link className="button ghost" to="/history"><ArrowLeft size={16} />History</Link>
        <div className="action-group"><button className="button secondary" onClick={async () => { try { await navigator.clipboard.writeText(feedbackText); notify('Feedback copied to clipboard.') } catch { notify('Could not copy automatically.', 'error') } }}><Clipboard size={15} />Copy feedback</button><button className="button secondary" onClick={() => window.print()}><Printer size={15} />Save as PDF</button><Link className="button primary" to="/evaluate"><RotateCcw size={15} />Evaluate another</Link></div>
      </div>
      <section className="result-hero card" style={{ '--score-color': scoreStyle.color, '--score-soft': scoreStyle.soft, '--score-progress': `${percent}%` }}>
        <div className="result-hero-copy"><p className="eyebrow">YOUR EVALUATION · {evaluation.subject} · {evaluation.marks} MARKS</p><h1>Thoughtful work,<br />with room to grow.</h1><p className="result-summary">{evaluation.question}</p><span className="verdict">{scoreStyle.text}</span><p className="field-hint" style={{ marginTop: 10 }}>{date} · {evaluation.word_count} words · {evaluation.source === 'handwritten' ? 'Handwritten transcript' : 'Typed answer'}</p></div>
        <motion.div className="score-ring" initial={{ '--score-progress': '0%' }} animate={{ '--score-progress': `${percent}%` }} transition={{ duration: .9, ease: 'easeOut' }}><div className="score-center"><CountUp value={Number(evaluation.total_score)} /><div className="score-max">out of {evaluation.max_marks}</div></div></motion.div>
      </section>
      <div className="result-layout">
        <section className="card chart-card"><p className="eyebrow">THE BIG PICTURE</p><h3>Rubric overview</h3><div className="chart-container"><ResponsiveContainer width="100%" height="100%"><RadarChart data={chartData} outerRadius="72%"><PolarGrid stroke="var(--line)" /><PolarAngleAxis dataKey="dimension" tick={{ fill: 'var(--muted)', fontSize: 9 }} /><Radar dataKey="score" stroke="#777bd0" fill="#777bd0" fillOpacity={0.35} strokeWidth={2} /></RadarChart></ResponsiveContainer></div></section>
        <section className="card"><p className="eyebrow">SEVEN DIMENSIONS</p><h3 style={{ marginBottom: 18 }}>Where your marks came from</h3><div className="dimension-list">{Object.entries(evaluation.dimension_scores || {}).map(([key, item]) => <details key={key} className="dimension-row"><summary className="dimension-top"><span>{LABELS[key] || key}</span><span className="dimension-score"><strong>{item.score}</strong> / {item.max}</span></summary><div className="dimension-bar"><span style={{ width: `${item.max ? item.score / item.max * 100 : 0}%` }} /></div><p className="dimension-comment">{item.comment}</p></details>)}</div></section>
      </div>
      {evaluation.one_priority_to_improve && <section className="card priority-card result-section"><p className="eyebrow">YOUR NEXT SMALL STEP</p><h3>One priority to improve</h3><p>{evaluation.one_priority_to_improve}</p></section>}
      <div className="result-columns result-section">
        <section className="card"><p className="eyebrow">WHAT’S WORKING</p><h3>Strengths</h3><ul className="feedback-list">{evaluation.strengths?.map((item, i) => <li key={i}>{item}</li>)}</ul></section>
        <section className="card"><p className="eyebrow">ROOM TO GROW</p><h3>Gaps to address</h3><ul className="feedback-list">{evaluation.gaps?.map((item, i) => <li key={i}>{item}</li>)}</ul></section>
      </div>
      <section className="card result-section"><p className="eyebrow">BUILD THE NEXT DRAFT</p><h3>Missing points & examples</h3><div className="result-columns"><div><h4>Points to consider</h4><ul className="feedback-list">{evaluation.missing_points?.map((item, i) => <li key={i}>{item}</li>)}</ul></div><div><h4>Examples or data to add</h4><ul className="feedback-list">{evaluation.missing_examples_or_data?.map((item, i) => <li key={i}>{item}</li>)}</ul></div></div></section>
      {evaluation.factual_flags?.length > 0 && <section className="card result-section"><p className="eyebrow">CHECK THESE DETAILS</p><h3>Facts to verify</h3><ul className="feedback-list">{evaluation.factual_flags.map((item, i) => <li key={i}><span className="verify-badge">verify</span><strong>{item.snippet}</strong> — {item.issue}</li>)}</ul></section>}
      <section className="card result-section"><p className="eyebrow">MAKE EVERY LINE COUNT</p><h3>Line-by-line suggestions</h3>{evaluation.line_level_suggestions?.length ? evaluation.line_level_suggestions.map((item, i) => <div className="suggestion-row" key={i}><div className="quote">“{item.snippet}”</div><div className="suggestion">{item.suggestion}</div></div>) : <p className="muted">No line-specific edits this time. Use the dimension feedback above to shape your next draft.</p>}</section>
      <section className="card result-section"><p className="eyebrow">A CLEARER FRAME</p><h3>Improved structure</h3><div className="result-columns" style={{ marginTop: 16 }}><div><h4>Introduction</h4><p>{evaluation.improved_structure?.introduction}</p></div><div><h4>Body headings</h4><ul className="feedback-list">{evaluation.improved_structure?.body_headings?.map((item, i) => <li key={i}>{item}</li>)}</ul><h4>Conclusion</h4><p>{evaluation.improved_structure?.conclusion}</p></div></div></section>
      <div className="result-columns result-section"><CopyPanel title="Model introduction" text={evaluation.model_introduction} /><CopyPanel title="Model conclusion" text={evaluation.model_conclusion} /></div>
      <section className="card result-section"><p className="eyebrow">A FINAL NOTE</p><h3>Overall feedback</h3><p style={{ margin: '12px 0 0' }}>{evaluation.overall_feedback}</p><p className="field-hint" style={{ marginTop: 12 }}>Word-limit check: {evaluation.word_limit_verdict} · Actual count: {evaluation.word_count}</p></section>
      <details className="card details-panel result-section"><summary>Read your original {evaluation.source === 'handwritten' ? 'transcript' : 'answer'}</summary><div className="transcript-preview" style={{ marginTop: 15 }}>{evaluation.answer_text}</div></details>
    </article>
  )
}
