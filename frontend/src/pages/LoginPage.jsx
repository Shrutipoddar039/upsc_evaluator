import { BookOpenCheck, Check, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'

export default function LoginPage() {
  return (
    <main className="login-screen">
      <div className="login-layout">
        <section className="login-story">
          <Link className="brand login-brand" to="/login" aria-label="UPSC Answer Evaluator">
            <span className="brand-mark"><BookOpenCheck size={19} /></span>
            <span className="brand-name">UPSC <i>Answer Evaluator</i></span>
          </Link>
          <div className="login-story-copy">
            <p className="eyebrow">A CALMER WAY TO GET BETTER</p>
            <h1>Every answer<br /><em>moves you forward.</em></h1>
            <p>Thoughtful, rubric-based feedback for your UPSC Mains practice—one clear next step at a time.</p>
          </div>
          <div className="login-illustration" aria-hidden="true">
            <div className="login-note login-note-back" />
            <div className="login-note login-note-front">
              <span className="login-note-mark"><BookOpenCheck size={24} /></span>
              <span className="login-note-rule" />
              <span className="login-note-rule short" />
              <span className="login-note-rule" />
              <span className="login-note-rule medium" />
            </div>
            <div className="login-sparkle"><Sparkles size={22} /></div>
          </div>
          <div className="login-benefits">
            <span><Check size={14} /> Your practice, organized</span>
            <span><Check size={14} /> Built for steady progress</span>
          </div>
        </section>
        <section className="login-panel">
          <div className="login-card">
            <p className="eyebrow">WELCOME</p>
            <h2>Your study space</h2>
            <p className="login-intro">Ready for a little practice today?</p>
            <Link className="button primary login-submit" to="/evaluate">Open my study space</Link>
            <p className="login-footnote">No password needed. Your practice starts here.</p>
          </div>
        </section>
      </div>
    </main>
  )
}
