import path from 'path';
import { fileURLToPath } from 'url';
import multer from 'multer';
import { randomUUID } from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { env } from '../config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS_DIR = path.resolve(__dirname, '../../uploads/campaigns');

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_SIZE_BYTES = 2 * 1024 * 1024; // 2MB

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(Object.assign(new Error('Tipo de archivo no permitido. Solo se aceptan jpg, png y webp.'), { status: 400 }));
    }
  },
}).single('image');

export function imageUploadHandler(req: Request, res: Response, next: NextFunction) {
  upload(req, res, (err) => {
    if (err) {
      const status = (err as NodeJS.ErrnoException & { status?: number }).status ?? 400;
      const message = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
        ? 'El archivo excede el tamaño máximo permitido de 2MB.'
        : (err as Error).message;
      res.status(status).json({ error: { code: 'UPLOAD_ERROR', message } });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: { code: 'UPLOAD_ERROR', message: 'No se recibió ningún archivo.' } });
      return;
    }
    const url = `${env.backendBaseUrl}/uploads/campaigns/${req.file.filename}`;
    res.status(201).json({ data: { url } });
  });
}
