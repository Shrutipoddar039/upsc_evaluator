import React, { createContext, lazy, Suspense, useContext, useEffect, useMemo, useState } from 'react'
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { BookOpenCheck, ChartNoAxesCombined, Moon, Plus, Sun } from 'lucide-react'
import { api, friendlyError } from './lib/api'
const EvaluatePage = lazy(() => import('./pages/EvaluatePage'))
const ResultPage = lazy(() => import('./pages/ResultPage'))
const HistoryPage = lazy(() => import('./pages/HistoryPage'))

const AppContext = createContext(null)
export const useApp = () => useContext(AppContext)

const LoginPage = lazy(() => import('./pages/LoginPage'))

function AppLayout() {
  return <Shell><AnimatedOutlet /></Shell>
}

function AnimatedOutlet() {
  const location = useLocation()
  const reduceMotion = useReducedMotion()
  return (
    <AnimatePresence mode="wait">
      <motion.div key={location.pathname} className="page-transition"
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduceMotion ? {} : { opacity: 0, y: -5 }}
        transition={{ duration: 0.2 }}>
        <Outlet />
      </motion.div>
    </AnimatePresence>
  )
}

function Shell({ children }) {
  const { theme, toggleTheme } = useApp()
  const today = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())
  return (
    <>
      <div className="app-shell">
        <aside className="sidebar">
          <Link className="brand" to="/evaluate" aria-label="UPSC Answer Evaluator home">
            <span className="brand-mark"><BookOpenCheck size={19} /></span>
            <span className="brand-name">UPSC <i>Answer Evaluator</i></span>
          </Link>
          <p className="sidebar-label">YOUR STUDY DESK</p>
          <nav className="sidebar-nav" aria-label="Main navigation">
            <NavLink to="/evaluate"><Plus size={18} /><span>New evaluation</span></NavLink>
            <NavLink to="/history"><ChartNoAxesCombined size={18} /><span>History &amp; progress</span></NavLink>
          </nav>
          <div className="sidebar-footer">
            <div className="account-chip"><span className="account-avatar">S</span><span><strong>Your study space</strong><small>Shared study desk</small></span></div>
          </div>
        </aside>
        <section className="workspace">
          <header className="topbar">
            <span className="topbar-date">{today}</span>
            <div className="top-actions">
              <button className="icon-button" onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>
                {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
              </button>
            </div>
          </header>
          <main className="main-content">{children}</main>
        </section>
      </div>
      <nav className="mobile-tabs" aria-label="Mobile navigation">
        <NavLink to="/evaluate"><Plus size={19} /><span>Practice</span></NavLink>
        <NavLink to="/history"><ChartNoAxesCombined size={19} /><span>Progress</span></NavLink>
      </nav>
    </>
  )
}

function NotFound() {
  return <section className="empty-state card"><span className="eyebrow">PAGE NOT FOUND</span><h1>Let’s find your way back.</h1><Link className="button primary" to="/evaluate">Start an evaluation</Link></section>
}

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (this.state.failed) return <main className="main-content"><section className="empty-state card"><span className="eyebrow">A MOMENTARY HICCUP</span><h1>We couldn’t open this page.</h1><p>Please refresh and try again.</p><button className="button primary" onClick={() => window.location.reload()}>Refresh page</button></section></main>
    return this.props.children
  }
}

export default function App() {
  const [toast, setToast] = useState(null)
  const [maxImages, setMaxImages] = useState(12)
  const systemTheme = () => window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  const [theme, setTheme] = useState(() => localStorage.getItem('study-theme') || systemTheme())

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('study-theme', theme)
  }, [theme])
  useEffect(() => {
    api('/api/config').then((data) => setMaxImages(data.max_images)).catch((error) => setToast({ message: friendlyError(error), kind: 'error' }))
  }, [])
  useEffect(() => {
    if (!toast) return undefined
    const timer = window.setTimeout(() => setToast(null), 4200)
    return () => window.clearTimeout(timer)
  }, [toast])
  const context = useMemo(() => ({
    maxImages,
    theme,
    toggleTheme: () => setTheme((value) => value === 'dark' ? 'light' : 'dark'),
    notify: (message, kind = 'success') => setToast({ message, kind }),
  }), [maxImages, theme])

  return (
    <AppContext.Provider value={context}>
      <ErrorBoundary>
        <Suspense fallback={<div className="auth-loading"><span className="mini-spinner" />Opening your study space…</div>}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<AppLayout />}>
              <Route path="/" element={<Navigate to="/login" replace />} />
              <Route path="/evaluate" element={<EvaluatePage />} />
              <Route path="/result/:id" element={<ResultPage />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </Suspense>
      </ErrorBoundary>
      {toast && <div className={`toast ${toast.kind}`} role="status" aria-live="polite">{toast.message}</div>}
    </AppContext.Provider>
  )
}
