import bcrypt from 'bcrypt';
import { db } from '../config/index.js';
import { userRepository } from '../repositories/user.repository.js';
import type { UserRole } from '../models/user.model.js';

const MAX_USERS_PER_TENANT = 5;
const BCRYPT_ROUNDS = 12;

export const userService = {
  async createUser(
    tenantId: string,
    email: string,
    role: UserRole,
    password: string,
  ) {
    const count = await userRepository(db).countByTenant(tenantId);
    if (count >= MAX_USERS_PER_TENANT) {
      throw Object.assign(
        new Error('Límite de usuarios alcanzado (máximo 5 por tenant)'),
        { code: 'USER_LIMIT_REACHED', status: 400 },
      );
    }
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    return userRepository(db).create(tenantId, { email, role, passwordHash });
  },
};
