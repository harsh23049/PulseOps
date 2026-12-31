import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Braces,
  BellRing,
  HeartPulse,
  Layers,
  ScanSearch,
} from 'lucide-react';
export function Landing() {
  return (
    <main className="mx-auto max-w-6xl px-6 pb-16">
      <header className="flex items-center justify-between border-b border-slate-800 py-6">
        <strong className="flex gap-2 text-xl">
          <Activity className="text-emerald-400" />
          PulseOps
        </strong>
        <nav className="flex gap-4 text-sm">
          <a href="#workflow">Workflow</a>
          <Link to="/login">Sign in</Link>
        </nav>
      </header>
      <div className="grid items-center gap-10 py-16 lg:grid-cols-[1.4fr_1fr] lg:py-24">
        <div>
          <p className="eyebrow">API observability & incident response</p>
          <h1 className="my-6 text-5xl font-semibold tracking-tight sm:text-6xl">
            From the first error
            <br />
            to a <span className="text-emerald-300">clear response.</span>
          </h1>
          <p className="max-w-xl text-lg leading-8 text-slate-300">
            Monitor your Express APIs, catch regressions and investigate incidents with your team.
            Bring metrics, availability checks and runbooks into one workspace.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-5">
            <Link className="primary" to="/register">
              Create an account <ArrowRight size={16} />
            </Link>
            <a
              className="text-sm underline"
              href="https://github.com/harsh23049/PulseOps/tree/develop#readme"
            >
              Read the docs
            </a>
          </div>
        </div>
        <section id="workflow" className="panel">
          <h2 className="eyebrow">How it works</h2>
          {[
            'Connect your Node.js service',
            'Evaluate thresholds and availability',
            'Assign and investigate incidents',
            'Verify recovery and resolve',
          ].map((s, i) => (
            <div
              className="flex items-center gap-4 border-b border-slate-800 py-5 last:border-0"
              key={s}
            >
              <span className="font-mono text-emerald-300">0{i + 1}</span>
              {s}
            </div>
          ))}
        </section>
      </div>
      <section aria-label="Product features" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {(
          [
            [
              Braces,
              'API monitoring',
              'Follow request volume, server errors and latency percentiles by environment.',
            ],
            [
              BellRing,
              'Alert rules',
              'Set thresholds and examine the evaluations behind each breach.',
            ],
            [
              Layers,
              'Incident response',
              'Assign owners, record findings and keep a shared timeline.',
            ],
            [HeartPulse, 'Uptime checks', 'Track HTTP observations, response time and coverage.'],
            [BookOpen, 'Knowledge base', 'Find sections of indexed runbooks with semantic search.'],
            [
              ScanSearch,
              'AI investigations',
              'Review cited hypotheses with your team when Gemini is configured.',
            ],
          ] as const
        ).map(([Icon, title, description]) => (
          <article className="panel" key={title}>
            <Icon className="mb-5 text-emerald-300" />
            <h2 className="font-semibold">{title}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">{description}</p>
          </article>
        ))}
      </section>
    </main>
  );
}
