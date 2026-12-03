import React from 'react';
import { FlightSample } from '../types';

interface Props {
  samples: FlightSample[];
  cursorIndex: number;
}

type MetricKey = 'altitudeM' | 'airspeedKmh' | 'equipmentTempC' | 'busPowerW' | 'verticalSpeedMs';

const METRICS: { key: MetricKey; label: string; unit: string; color: string }[] = [
  { key: 'altitudeM', label: 'Altitude', unit: 'm', color: '#38bdf8' },
  { key: 'airspeedKmh', label: 'Airspeed', unit: 'km/h', color: '#34d399' },
  { key: 'verticalSpeedMs', label: 'Vert Speed', unit: 'm/s', color: '#a78bfa' },
  { key: 'equipmentTempC', label: 'Equip Temp', unit: '°C', color: '#f87171' },
  { key: 'busPowerW', label: 'Bus Power', unit: 'W', color: '#fbbf24' },
];

export const ReplayChart: React.FC<Props> = ({ samples, cursorIndex }) => {
  const [metric, setMetric] = React.useState<MetricKey>('altitudeM');
  const active = METRICS.find((m) => m.key === metric)!;

  const validValues = samples
    .map((s) => s[metric])
    .filter((v): v is number => v !== null && v !== undefined);

  const min = validValues.length ? Math.min(...validValues) : 0;
  const max = validValues.length ? Math.max(...validValues) : 1;
  const span = max - min || 1;

  const width = 760;
  const height = 200;
  const padX = 16;
  const padY = 18;

  // Break SVG path on null (missing sensor data) so gaps are visible instead of false 0s
  let pathD = '';
  let penDown = false;
  samples.forEach((s, idx) => {
    const val = s[metric];
    if (val === null || val === undefined) {
      penDown = false;
      return;
    }
    const x =
      samples.length === 1
        ? width / 2
        : padX + (idx / (samples.length - 1)) * (width - padX * 2);
    const y = height - padY - ((val - min) / span) * (height - padY * 2);
    pathD += `${penDown ? 'L' : 'M'} ${x.toFixed(1)} ${y.toFixed(1)} `;
    penDown = true;
  });

  const cursorX =
    samples.length > 1 && cursorIndex >= 0
      ? padX + (Math.min(cursorIndex, samples.length - 1) / (samples.length - 1)) * (width - padX * 2)
      : null;

  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <h3>Flight Time-Series &amp; Replay Timeline</h3>
          <span className="muted">
            {samples.length} samples • Missing sensor values appear as gaps (never zeroed)
          </span>
        </div>
        <div className="metric-tabs">
          {METRICS.map((m) => (
            <button
              key={m.key}
              className={`tab-btn ${m.key === metric ? 'active' : ''}`}
              onClick={() => setMetric(m.key)}
            >
              {m.label} ({m.unit})
            </button>
          ))}
        </div>
      </div>

      {samples.length === 0 ? (
        <div className="empty-chart">Create and start a flight session to record or replay telemetry.</div>
      ) : (
        <div>
          <div className="chart-range">
            <span>Max: {validValues.length ? `${max.toFixed(2)} ${active.unit}` : '—'}</span>
            <span>Min: {validValues.length ? `${min.toFixed(2)} ${active.unit}` : '—'}</span>
          </div>
          <svg viewBox={`0 0 ${width} ${height}`} className="telemetry-svg" preserveAspectRatio="none">
            <line x1={padX} y1={padY} x2={width - padX} y2={padY} stroke="#1e293b" strokeDasharray="4 4" />
            <line x1={padX} y1={height / 2} x2={width - padX} y2={height / 2} stroke="#1e293b" strokeDasharray="4 4" />
            <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="#1e293b" strokeDasharray="4 4" />
            {pathD && <path d={pathD} fill="none" stroke={active.color} strokeWidth="2.5" strokeLinejoin="round" />}
            {cursorX !== null && (
              <line x1={cursorX} y1={4} x2={cursorX} y2={height - 4} stroke="#f8fafc" strokeWidth="1.5" strokeDasharray="3 3" />
            )}
          </svg>
        </div>
      )}
    </div>
  );
};
