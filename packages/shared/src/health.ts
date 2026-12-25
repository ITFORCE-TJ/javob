export type ComponentStatus = 'up' | 'down';

export interface HealthResponse {
  status: 'ok' | 'error';
  service: string;
  version: string;
  uptimeSec: number;
  checks?: Record<string, { status: ComponentStatus; latencyMs?: number; error?: string }>;
}
