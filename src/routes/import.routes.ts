import { Router } from 'express';
import multer from 'multer';
import { requireRole, ADMIN_ROLES } from '../middlewares/role-check.js';
import { previewImport, importItems, downloadTemplate } from '../controllers/inventory.controller.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

export const importRouter = Router();

importRouter.get('/template', requireRole(...ADMIN_ROLES), downloadTemplate);
importRouter.post('/preview', requireRole(...ADMIN_ROLES), upload.single('file'), previewImport);
importRouter.post('/', requireRole(...ADMIN_ROLES), upload.single('file'), importItems);
