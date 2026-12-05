import dotenv from 'dotenv';
import express from 'express';

dotenv.config();

const app = express();
const port = Number(process.env.PORT || 5050);

app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'demo-customer-app' });
});

app.listen(port, () => {
  console.info(`Demo customer app listening on http://localhost:${port}`);
});
