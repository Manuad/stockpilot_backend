import type { Request, Response, NextFunction } from 'express';
import { deliveryAddressService } from '../services/delivery-address.service.js';
import type { CreateDeliveryAddressDto, UpdateDeliveryAddressDto } from '../models/delivery-address.model.js';

export async function listAddresses(req: Request, res: Response, next: NextFunction) {
  try {
    const tenantId = req.tenant!.id;
    const clientId = req.params['id'] as string;
    const addresses = await deliveryAddressService.listByClient(tenantId, clientId);
    res.json({ data: addresses });
  } catch (e) {
    next(e);
  }
}

export async function createAddress(req: Request, res: Response, next: NextFunction) {
  try {
    const tenantId = req.tenant!.id;
    const clientId = req.params['id'] as string;
    const body = req.body as CreateDeliveryAddressDto;

    if (!body.label?.trim()) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'El campo "label" es obligatorio.' } });
      return;
    }
    if (!body.addressLine1?.trim()) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'El campo "addressLine1" es obligatorio.' } });
      return;
    }
    if (!body.city?.trim()) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'El campo "city" es obligatorio.' } });
      return;
    }
    if (!body.state?.trim()) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'El campo "state" es obligatorio.' } });
      return;
    }
    if (!body.postalCode?.trim()) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'El campo "postalCode" es obligatorio.' } });
      return;
    }

    const address = await deliveryAddressService.create(tenantId, clientId, body);
    res.status(201).json({ data: address });
  } catch (e) {
    next(e);
  }
}

export async function updateAddress(req: Request, res: Response, next: NextFunction) {
  try {
    const tenantId = req.tenant!.id;
    const clientId = req.params['id'] as string;
    const addressId = req.params['addressId'] as string;
    const body = req.body as UpdateDeliveryAddressDto;

    const address = await deliveryAddressService.update(tenantId, clientId, addressId, body);
    res.json({ data: address });
  } catch (e) {
    next(e);
  }
}

export async function deleteAddress(req: Request, res: Response, next: NextFunction) {
  try {
    const tenantId = req.tenant!.id;
    const clientId = req.params['id'] as string;
    const addressId = req.params['addressId'] as string;

    await deliveryAddressService.delete(tenantId, clientId, addressId);
    res.json({ data: { deleted: true } });
  } catch (e) {
    next(e);
  }
}
