import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { requireAuth } from './src/middleware/auth.ts';
import { coreRouter } from './src/routes/coreRoutes.ts';
import { treasuryReportsRouter } from './src/routes/treasuryAndReportsRoutes.ts';
import { ministryAdminRouter } from './src/routes/ministryAndAdminRoutes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));

// Public health check (no eager DB probe)
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'hotel-rona-backoffice', timezone: 'Asia/Riyadh' });
});

// Protected REST API routes
app.use('/api', requireAuth, coreRouter);
app.use('/api', requireAuth, treasuryReportsRouter);
app.use('/api', requireAuth, ministryAdminRouter);

// API 404 handler
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Hotel Rona Financial Back-Office running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
