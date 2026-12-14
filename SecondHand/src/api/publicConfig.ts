import { apiRequest } from './client';

export type PublicConfig = {
  whatsappNumber: string | null;
  platformFeePercent: number;
};

export function getPublicConfig(): Promise<PublicConfig> {
  return apiRequest<PublicConfig>('/config/public');
}
