export type UserRole = 'operativo' | 'admin' | 'super_admin' | 'godmode';

export interface User {
  id: string;
  tenantId: string;
  email: string;
  role: UserRole;
  passwordHash: string;
  createdAt: Date;
}

export interface CreateUserDto {
  email: string;
  role: UserRole;
  passwordHash: string;
}
