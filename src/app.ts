import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { apiRouter } from './routes/index.js';
import { errorHandler } from './middlewares/error-handler.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const app = express();

app.use(express.json());
app.use('/uploads', express.static(path.resolve(__dirname, '../uploads')));
app.use('/api/v1', apiRouter);
app.use(errorHandler);
