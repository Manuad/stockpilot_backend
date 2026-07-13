export interface CustomerTier {
  id: string;
  tenantId: string;
  name: string;
  minBimonthlyConsumption: number;
  fixedDiscountPercentage: number;
  markupPercentage: number;
  logisticsEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTierDto {
  name: string;
  minBimonthlyConsumption: number;
  fixedDiscountPercentage: number;
  markupPercentage?: number | undefined;
  logisticsEnabled?: boolean | undefined;
}

export interface UpdateTierDto {
  name?: string | undefined;
  minBimonthlyConsumption?: number | undefined;
  fixedDiscountPercentage?: number | undefined;
  markupPercentage?: number | undefined;
  logisticsEnabled?: boolean | undefined;
}
