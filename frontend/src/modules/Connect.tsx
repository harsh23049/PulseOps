import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useSummary } from './Overview';
function Copy({ code }: { code: string }) {
  const [label, set] = useState('Copy');
  return (
    <div className="my-3 rounded-lg bg-slate-950 p-3">
      <button
        type="button"
        className="secondary float-right"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code);
            set('Copied');
          } catch {
            set('Select and copy manually');
          }
        }}
      >
        {label}
      </button>
      <pre className="overflow-auto text-xs leading-6 text-emerald-200">{code}</pre>
    </div>
  );
}
export function Connect({
  ws,
  project,
  environment,
  hasKey,
}: {
  ws: string;
  project: string;
  environment: string;
  hasKey: boolean;
}) {
  const { data, error, refetch } = useSummary(ws, '24', project, environment);
  const endpoint = new URL(import.meta.env.VITE_API_URL || '/api/v1', window.location.origin)
    .origin;
  return (
    <section className="panel space-y-3">
      <h2 className="font-semibold">Connect your API</h2>
      <ol className="flex flex-wrap gap-4 text-sm">
        {(
          [
            ['Workspace', true],
            ['Project', true],
            ['Environment', true],
            ['API key', hasKey],
            ['Telemetry', data?.received],
            ['Alert rule', data?.rules],
            ['Uptime check', data?.checks],
          ] as const
        ).map(([label, done], i) => (
          <li key={label} className={done ? 'text-emerald-300' : 'text-slate-300'}>
            {done ? '✓' : i + 1 + '.'} {label}
          </li>
        ))}
      </ol>
      <p className="text-sm" aria-live="polite">
        {error
          ? 'Unable to check ingestion.'
          : !data
            ? 'Checking ingestion…'
            : data.received
              ? 'Telemetry received for this environment.'
              : 'Waiting for your first request.'}{' '}
        <button className="underline" onClick={() => refetch()}>
          Check now
        </button>
      </p>
      <details>
        <summary className="text-sm text-emerald-300">SDK setup and troubleshooting</summary>
        <p className="mt-3 text-sm">
          Generate a key below. Keep it in your service environment as PULSEOPS_API_KEY. The SDK is
          distributed locally. From the PulseOps checkout run
        </p>
        <Copy code={'npm run build:sdk\nnpm pack --workspace=pulseops-node'} />
        <p className="text-sm">
          In your Express application, install the generated archive and mount middleware before
          routes.
        </p>
        <Copy code={'npm install /path/to/PulseOps/pulseops-node-0.1.0.tgz'} />
        <Copy
          code={`const pulse = require('pulseops-node');
pulse.init({
  apiKey: process.env.PULSEOPS_API_KEY,
  endpoint: '${endpoint}'
});
app.use(pulse.requestMiddleware());`}
        />
        <p className="text-sm">
          Use the Express API origin reachable from your service. Send a request to your app and
          wait for the batch to flush. Check connectivity, selected environment, key expiration and
          clock skew. Create an{' '}
          <a href="#alerts" className="underline">
            alert
          </a>{' '}
          and{' '}
          <a href="#uptime" className="underline">
            uptime check
          </a>
          . A breach opens an{' '}
          <Link className="underline" to={'/workspaces/' + ws + '/incidents'}>
            incident
          </Link>
          . Configured AI can suggest causes for human review.
        </p>
      </details>
    </section>
  );
}
