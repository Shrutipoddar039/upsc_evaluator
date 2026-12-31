import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CalendarDays, Search, Trash2 } from 'lucide-react'
import { api, friendlyError } from '../lib/api'
import { useApp } from '../App'
import PageHeading from '../components/PageHeading'

const SUBJECTS = ['All', 'GS1', 'GS2', 'GS3', 'GS4', 'Essay', 'Optional']
const TIPS = {
  'Directive adherence': 'Circle the directive before drafting.',
  Introduction: 'Begin with context, then state your line of argument.',
  'Content accuracy': 'Anchor claims in precise examples and evidence.',
  Multidimensionality: 'Add a relevant stakeholder or second lens.',
  'Structure & presentation': 'Make your reasoning easy to scan.',
  Conclusion: 'Close with a practical, balanced way forward.',
  'Language & word limit': 'Trim repetition and keep sentences direct.',
}

export default function HistoryPage() {
  const { notify } = useApp()
  const navigate = useNavigate()
  const [items, setItems] = useState([])
  const [stats, setStats] = useState(null)
  const [subject, setSubject] = useState('All')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [offset, setOffset] = useState(0)

  async function load(append = false) {
    setLoading(true)
    setError('')
    try {
      const [history, progress] = await Promise.all([
        api(`/api/evaluations?limit=100&offset=${offset}`),
        api('/api/stats'),
      ])
      setItems((current) => append ? [...current, ...history.items] : history.items)
      setStats(progress)
    } catch (reason) {
      setError(friendlyError(reason))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { void load(offset > 0) }, [offset])

  const visibleItems = useMemo(() => items.filter((item) =>
    (subject === 'All' || item.subject === subject) && item.question.toLowerCase().includes(search.toLowerCase())
  ), [items, subject, search])

  async function deleteItem() {
    if (!confirm) return
    setDeleting(true)
    try {
      await api(`/api/evaluations/${confirm.id}`, { method: 'DELETE' })
      setItems((current) => current.filter((item) => item.id !== confirm.id))
      setConfirm(null)
      notify('Evaluation removed from your history.')
      api('/api/stats').then(setStats).catch((reason) => notify(friendlyError(reason), 'error'))
    } catch (reason) {
      notify(friendlyError(reason), 'error')
    } finally {
      setDeleting(false)
    }
  }

  const timeline = stats?.scores_over_time?.map((item) => ({
    ...item,
    date_label: new Date(item.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
  })) || []

  return (
    <>
      <PageHeading eyebrow="SMALL GAINS ADD UP" title="History & progress" description="See how your answers are changing, one practice at a time." action={<Link className="button primary" to="/evaluate">New evaluation</Link>} />
      {error && <section className="card"><p className="inline-error">{error}</p><button className="button secondary small" onClick={() => void load()}>Try again</button></section>}
      {loading ? <section className="card evaluation-loading"><span className="mini-spinner" /><p className="muted">Gathering your progress…</p></section> : <>
        <div className="stats-grid">
          <div className="stat-card"><span className="stat-number">{stats?.total_evaluations || 0}</span><span className="stat-label">Answers evaluated</span></div>
          <div className="stat-card"><span className="stat-number">{stats?.average_score_percent != null ? `${stats.average_score_percent}%` : '—'}</span><span className="stat-label">Average score</span></div>
          <div className="stat-card"><span className="stat-number">{stats?.weakest_dimensions?.[0]?.average_percent != null ? `${stats.weakest_dimensions[0].average_percent}%` : '—'}</span><span className="stat-label">Lowest rubric average</span></div>
        </div>
        {stats?.total_evaluations > 0 && <div className="charts-grid">
          <section className="card"><p className="eyebrow">YOUR PRACTICE OVER TIME</p><h3>Score trend</h3><div className="chart-container"><ResponsiveContainer width="100%" height="100%"><LineChart data={timeline} margin={{ top: 10, right: 10, bottom: 0, left: -15 }}><CartesianGrid stroke="var(--line)" strokeDasharray="3 3" /><XAxis dataKey="date_label" tick={{ fill: 'var(--muted)', fontSize: 10 }} /><YAxis domain={[0, 100]} tick={{ fill: 'var(--muted)', fontSize: 10 }} unit="%" /><Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 10, color: 'var(--ink)' }} formatter={(value) => [`${value}%`, 'Score']} /><Line type="monotone" dataKey="score_percent" stroke="#777bd0" strokeWidth={2.5} dot={{ r: 3, fill: '#777bd0' }} activeDot={{ r: 5 }} /></LineChart></ResponsiveContainer></div></section>
          <section className="card"><p className="eyebrow">BY PAPER</p><h3>Average score</h3><div className="chart-container"><ResponsiveContainer width="100%" height="100%"><BarChart data={stats.average_by_subject} margin={{ top: 10, right: 6, bottom: 0, left: -15 }}><CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} /><XAxis dataKey="subject" tick={{ fill: 'var(--muted)', fontSize: 10 }} /><YAxis domain={[0, 100]} tick={{ fill: 'var(--muted)', fontSize: 10 }} unit="%" /><Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 10, color: 'var(--ink)' }} formatter={(value) => [`${value}%`, 'Average']} /><Bar dataKey="average_percent" fill="#777bd0" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div></section>
        </div>}
        {stats?.total_evaluations > 0 && <section className="card result-section"><p className="eyebrow">A PLACE TO FOCUS NEXT</p><h3>Your weakest areas</h3><p className="muted" style={{ margin: '5px 0 8px' }}>A gentle nudge from your rubric averages.</p>{stats.weakest_dimensions.map((item) => <div className="weak-area" key={item.key}><div><strong>{item.dimension}</strong><div className="field-hint">{TIPS[item.dimension] || 'Keep practising this skill deliberately.'}</div></div><span>{item.average_percent}%</span></div>)}</section>}
        <section className="result-section">
          <div className="history-toolbar"><div className="search-wrap"><Search size={16} /><input className="search-input" aria-label="Search questions" placeholder="Search your questions…" value={search} onChange={(event) => setSearch(event.target.value)} /></div><div className="filter-chips" role="group" aria-label="Filter by subject">{SUBJECTS.map((item) => <button className={subject === item ? 'selected' : ''} key={item} onClick={() => setSubject(item)}>{item}</button>)}</div></div>
          {visibleItems.length ? <div className="history-list">{visibleItems.map((item, index) => {
            const percent = item.marks ? Math.round(item.total_score / item.marks * 100) : 0
            return <article className="history-item" key={item.id} style={{ animation: `toast-in .2s ease-out ${Math.min(index, 8) * 35}ms both` }}>
              <div><Link to={`/result/${item.id}`} className="history-question">{item.question}</Link><div className="history-meta"><span className="subject-tag">{item.subject}</span><span>{item.marks} marks</span><span>·</span><CalendarDays size={12} /><time dateTime={item.created_at}>{new Date(item.created_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</time></div></div>
              <div className="history-side"><Link to={`/result/${item.id}`} className="score-chip">{Number(item.total_score).toFixed(1).replace(/\.0$/, '')}/{item.marks} <small>· {percent}%</small></Link><button className="delete-button" onClick={() => setConfirm(item)} aria-label="Delete evaluation"><Trash2 size={16} /></button></div>
            </article>
          })}</div> : <section className="card empty-state"><p className="eyebrow">{items.length ? 'NO MATCHES' : 'A FRESH PAGE'}</p><h2>{items.length ? 'Nothing matches that search.' : 'Your practice starts here.'}</h2><p>{items.length ? 'Try another search term or subject.' : 'Complete an evaluation and your progress will take shape here.'}</p>{!items.length && <Link className="button primary" to="/evaluate">Evaluate your first answer</Link>}</section>}
          {items.length >= (offset + 100) && <div style={{ textAlign: 'center', marginTop: 18 }}><button className="button secondary" onClick={() => setOffset((value) => value + 100)}>Load more</button></div>}
        </section>
      </>}
      {confirm && <div className="confirm-dialog" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setConfirm(null) }}><section className="confirm-box" role="dialog" aria-modal="true" aria-labelledby="delete-title"><p className="eyebrow">REMOVE FROM HISTORY</p><h3 id="delete-title">Delete this evaluation?</h3><p>This saved feedback will be permanently removed. This won’t affect your other practice.</p><div className="confirm-actions"><button className="button secondary" onClick={() => setConfirm(null)}>Keep it</button><button className="button danger" disabled={deleting} onClick={() => void deleteItem()}>{deleting ? 'Removing…' : 'Delete evaluation'}</button></div></section></div>}
    </>
  )
}
