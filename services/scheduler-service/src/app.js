import express from 'express';
import healthRoutes from './routes/health.routes.js';

const app = express();
app.disable('x-powered-by');
app.use('/health', healthRoutes);

export default app;
