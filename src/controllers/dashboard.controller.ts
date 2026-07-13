import type { Request, Response, NextFunction } from 'express';
import { dashboardService } from '../services/dashboard.service.js';

export async function getCampaignSignals(req: Request, res: Response, next: NextFunction) {
  try {
    const signals = await dashboardService.getCampaignSignals(req.tenant!.id);
    res.json({ data: signals });
  } catch (e) {
    next(e);
  }
}

export async function getSummary(req: Request, res: Response, next: NextFunction) {
  try {
    const summary = await dashboardService.getSummary(req.tenant!.id);
    res.json({ data: summary });
  } catch (e) {
    next(e);
  }
}

export async function getAdminWidgets(req: Request, res: Response, next: NextFunction) {
  try {
    const widgets = await dashboardService.getAdminWidgets(req.tenant!.id);
    res.json({ data: widgets });
  } catch (e) {
    next(e);
  }
}

export async function getOperativoWidgets(req: Request, res: Response, next: NextFunction) {
  try {
    const widgets = await dashboardService.getOperativoWidgets(req.tenant!.id, req.tenant!.actorId);
    res.json({ data: widgets });
  } catch (e) {
    next(e);
  }
}

export async function getTierProximity(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await dashboardService.getTierProximity(req.tenant!.id);
    res.json({ data });
  } catch (e) {
    next(e);
  }
}
