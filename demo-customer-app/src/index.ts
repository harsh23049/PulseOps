import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { PulseOps } from 'pulseops-node';

dotenv.config();

const app = express();
const port = Number(process.env.PORT || 5050);

const pulseops = new PulseOps({
  apiKey: process.env.PULSEOPS_API_KEY ?? '',
  endpoint: process.env.PULSEOPS_ENDPOINT ?? 'http://localhost:4000',
  serviceName: process.env.PULSEOPS_SERVICE_NAME ?? 'demo-customer-app',
  environment: process.env.PULSEOPS_ENVIRONMENT ?? 'DEVELOPMENT',
  excludeRoutes: ['/health'],
  batchSize: 10,
  flushIntervalMs: 3000,
  onError: (err) => {
    console.warn(
      '[PulseOps SDK] Telemetry delivery warning:',
      err instanceof Error ? err.message : err,
    );
  },
});

app.use(express.json());
app.use(pulseops.middleware());

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'demo-customer-app' });
});

app.get('/api/users', (_req: Request, res: Response) => {
  res.json({
    users: [
      { id: '1', name: 'Alice' },
      { id: '2', name: 'Bob' },
    ],
  });
});

app.get('/api/users/:id', (req: Request, res: Response) => {
  res.json({
    id: req.params.id,
    name: `User ${req.params.id}`,
  });
});

app.post('/api/orders', (req: Request, res: Response) => {
  const item = typeof req.body?.item === 'string' ? req.body.item : 'starter-plan';
  res.status(201).json({
    orderId: `ord_${Date.now()}`,
    item,
    status: 'created',
  });
});

app.get('/api/slow', async (req: Request, res: Response) => {
  const requestedDelay = Number(req.query.delayMs ?? 450);
  const delayMs = Number.isFinite(requestedDelay)
    ? Math.max(0, Math.min(requestedDelay, 3000))
    : 450;

  await new Promise((resolve) => setTimeout(resolve, delayMs));
  res.json({ status: 'ok', delayedMs: delayMs });
});

app.get('/api/error', (_req: Request, _res: Response, next: NextFunction) => {
  const err = Object.assign(new Error('Simulated downstream payment gateway timeout'), {
    name: 'PaymentGatewayTimeoutError',
    code: 'ETIMEDOUT',
  });
  next(err);
});

app.use(pulseops.errorMiddleware());
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const message = err instanceof Error ? err.message : 'Unexpected server error';
  res.status(500).json({ error: message });
});

const server = app.listen(port, () => {
  const address = server.address();
  console.info(
    `Demo customer app listening on http://localhost:${typeof address === 'object' && address ? address.port : port}`,
  );
});

async function shutdown() {
  const deadline = setTimeout(() => server.closeAllConnections(), 5000);
  await new Promise<void>((resolve) => server.close(() => resolve()));
  clearTimeout(deadline);
  await pulseops.close();
}

process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
