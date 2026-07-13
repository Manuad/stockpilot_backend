import { db } from '../config/index.js';
import { deliveryAddressRepository } from '../repositories/delivery-address.repository.js';
import { clientRepository } from '../repositories/client.repository.js';
import type { DeliveryAddress, CreateDeliveryAddressDto, UpdateDeliveryAddressDto } from '../models/delivery-address.model.js';

export const deliveryAddressService = {
  async listByClient(tenantId: string, clientId: string): Promise<DeliveryAddress[]> {
    const client = await clientRepository(db).findById(tenantId, clientId);
    if (!client) {
      throw Object.assign(
        new Error('No se encontró el cliente solicitado.'),
        { code: 'NOT_FOUND', status: 404 },
      );
    }
    return deliveryAddressRepository(db).findByClient(tenantId, clientId);
  },

  async create(
    tenantId: string,
    clientId: string,
    dto: CreateDeliveryAddressDto,
  ): Promise<DeliveryAddress> {
    const client = await clientRepository(db).findById(tenantId, clientId);
    if (!client) {
      throw Object.assign(
        new Error('No se encontró el cliente solicitado.'),
        { code: 'NOT_FOUND', status: 404 },
      );
    }
    return deliveryAddressRepository(db).create(tenantId, clientId, dto);
  },

  async update(
    tenantId: string,
    clientId: string,
    addressId: string,
    dto: UpdateDeliveryAddressDto,
  ): Promise<DeliveryAddress> {
    const addr = await deliveryAddressRepository(db).findById(tenantId, addressId);
    if (!addr || addr.externalClientId !== clientId) {
      throw Object.assign(
        new Error('No se encontró la dirección solicitada.'),
        { code: 'NOT_FOUND', status: 404 },
      );
    }
    const updated = await deliveryAddressRepository(db).update(tenantId, addressId, dto);
    if (!updated) {
      throw Object.assign(
        new Error('No se encontró la dirección solicitada.'),
        { code: 'NOT_FOUND', status: 404 },
      );
    }
    return updated;
  },

  async delete(tenantId: string, clientId: string, addressId: string): Promise<void> {
    const addr = await deliveryAddressRepository(db).findById(tenantId, addressId);
    if (!addr || addr.externalClientId !== clientId) {
      throw Object.assign(
        new Error('No se encontró la dirección solicitada.'),
        { code: 'NOT_FOUND', status: 404 },
      );
    }
    await deliveryAddressRepository(db).delete(tenantId, addressId);
  },
};
