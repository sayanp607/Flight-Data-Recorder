export type FlightPhase = 'TAXI' | 'CLIMB' | 'CRUISE' | 'DESCENT' | 'LANDING';
export type SessionStatus = 'CREATED' | 'RECORDING' | 'PAUSED' | 'COMPLETED' | 'INCOMPLETE';

export interface FlightSession {
  id: string;
  name: string;
  scenario: string;
  seed: number;
  intervalMs: number;
  status: SessionStatus;
  createdAtMs: number;
  updatedAtMs: number;
  lastCommittedTsMs: number;
  sampleCount: number;
}

export interface FlightSample {
  timestampMs: number;
  phase: FlightPhase;
  altitudeM: number | null;
  verticalSpeedMs: number | null;
  airspeedKmh: number | null;
  pitchDeg: number | null;
  rollDeg: number | null;
  equipmentTempC: number | null;
  busVoltageV: number | null;
  busCurrentA: number | null;
  busPowerW: number | null;
}

export interface EventMarker {
  id: string;
  timestampMs: number;
  type: 'THRESHOLD' | 'DROPOUT' | 'USER_NOTE';
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  message: string;
}

export interface MetricStats {
  min: number | null;
  max: number | null;
  avg: number | null;
  count: number;
}

export interface SessionSummary {
  sampleCount: number;
  missingFieldCount: number;
  altitudeM: MetricStats;
  airspeedKmh: MetricStats;
  equipmentTempC: MetricStats;
  busPowerW: MetricStats;
  markers: EventMarker[];
}

export interface ScenarioInfo {
  id: string;
  name: string;
  description: string;
}
