import type { ErrorRequestHandler } from 'express';

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  // multer errors (e.g. LIMIT_FILE_SIZE) don't carry a status code
  const multerCode = (err as { code?: string }).code;
  if (multerCode === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: { code: 'FILE_TOO_LARGE', message: 'El archivo excede el tamaño máximo permitido (5 MB).' } });
    return;
  }

  const status = (err as { status?: number }).status ?? 500;
  const code = multerCode ?? 'INTERNAL_SERVER_ERROR';
  const message = err instanceof Error ? err.message : 'An unexpected error occurred';
  const detail = (err as { detail?: unknown }).detail;

  console.error(JSON.stringify({ level: 'error', code, message, stack: err instanceof Error ? err.stack : undefined }));

  const body: Record<string, unknown> = { code, message };
  if (detail !== undefined) body['detail'] = detail;
  res.status(status).json({ error: body });
};
