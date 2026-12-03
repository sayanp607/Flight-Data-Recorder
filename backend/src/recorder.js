/**
 * Embedded Flight Data Recorder Engine (JS mirror of core/src/recorder.cpp).
 *
 * Pipeline:
 *   Flight scenario -> Sample generator -> Input validation -> Timestamping
 *   -> Recorder buffer -> Persistent storage -> Replay & Analytics
 *
 * EDUCATIONAL SIMULATION ONLY.
 */

const DEFAULT_THRESHOLDS = {
  maxDescentRateMs: -15.0,
  maxEquipmentTempC: 70.0,
  minBusVoltageV: 25.0,
  maxBusCurrentA: 4.5,
};

const NUMERIC_FIELDS = [
  'altitudeM',
  'verticalSpeedMs',
  'airspeedKmh',
  'pitchDeg',
  'rollDeg',
  'equipmentTempC',
  'busVoltageV',
  'busCurrentA',
];

function validateSample(sample, lastTimestampMs = 0) {
  if (!sample || typeof sample !== 'object') return 'Malformed sample packet';
  if (typeof sample.timestampMs !== 'number' || !Number.isFinite(sample.timestampMs) || sample.timestampMs <= 0) {
    return 'Invalid timestampMs';
  }
  if (lastTimestampMs > 0 && sample.timestampMs <= lastTimestampMs) {
    return 'Non-monotonic timestampMs';
  }
  for (const field of NUMERIC_FIELDS) {
    const val = sample[field];
    if (val !== null && val !== undefined) {
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        return `Non-finite value for ${field}`;
      }
    }
  }
  if (sample.airspeedKmh !== null && sample.airspeedKmh !== undefined && sample.airspeedKmh < 0) {
    return 'Negative airspeedKmh';
  }
  return '';
}

function normalizeSample(sample) {
  const normalized = {
    timestampMs: sample.timestampMs,
    phase: sample.phase || 'CLIMB',
  };
  for (const field of NUMERIC_FIELDS) {
    const val = sample[field];
    normalized[field] = val === undefined ? null : val;
  }
  normalized.busPowerW =
    normalized.busVoltageV !== null && normalized.busCurrentA !== null
      ? Number((normalized.busVoltageV * normalized.busCurrentA).toFixed(3))
      : null;
  return normalized;
}

function evaluateSampleMarkers(sample, thresholds = DEFAULT_THRESHOLDS, nextSeqFn) {
  const markers = [];
  const makeMarker = (type, severity, message) => ({
    id: `MRK-${nextSeqFn()}`,
    timestampMs: sample.timestampMs,
    type,
    severity,
    message,
  });

  if (
    sample.altitudeM === null ||
    sample.airspeedKmh === null ||
    sample.equipmentTempC === null ||
    sample.busVoltageV === null
  ) {
    markers.push(
      makeMarker('DROPOUT', 'WARNING', 'One or more simulated flight parameters unavailable (missing/null)')
    );
  }

  if (sample.verticalSpeedMs !== null && sample.verticalSpeedMs < thresholds.maxDescentRateMs) {
    markers.push(
      makeMarker(
        'THRESHOLD',
        'WARNING',
        `Rapid descent (${sample.verticalSpeedMs.toFixed(1)} m/s) exceeded demo limit (${thresholds.maxDescentRateMs} m/s)`
      )
    );
  }

  if (sample.equipmentTempC !== null && sample.equipmentTempC > thresholds.maxEquipmentTempC) {
    markers.push(
      makeMarker(
        'THRESHOLD',
        'CRITICAL',
        `Equipment temperature (${sample.equipmentTempC.toFixed(1)} °C) exceeded demo limit (${thresholds.maxEquipmentTempC} °C)`
      )
    );
  }

  if (sample.busVoltageV !== null && sample.busVoltageV < thresholds.minBusVoltageV) {
    markers.push(
      makeMarker(
        'THRESHOLD',
        'WARNING',
        `Bus voltage sag (${sample.busVoltageV.toFixed(2)} V) below demo limit (${thresholds.minBusVoltageV} V)`
      )
    );
  }

  return markers;
}

function computeStats(values) {
  if (!values.length) return { min: null, max: null, avg: null, count: 0 };
  let min = values[0];
  let max = values[0];
  let sum = 0;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }
  return {
    min: Number(min.toFixed(2)),
    max: Number(max.toFixed(2)),
    avg: Number((sum / values.length).toFixed(2)),
    count: values.length,
  };
}

function computeSessionSummary(samples, markers) {
  const altitudes = [];
  const airspeeds = [];
  const temps = [];
  const powers = [];
  let missingFieldCount = 0;

  for (const s of samples) {
    if (s.altitudeM !== null && s.altitudeM !== undefined) altitudes.push(s.altitudeM);
    else missingFieldCount++;

    if (s.airspeedKmh !== null && s.airspeedKmh !== undefined) airspeeds.push(s.airspeedKmh);
    else missingFieldCount++;

    if (s.equipmentTempC !== null && s.equipmentTempC !== undefined) temps.push(s.equipmentTempC);
    else missingFieldCount++;

    if (s.busPowerW !== null && s.busPowerW !== undefined) powers.push(s.busPowerW);
    else if (s.busVoltageV !== null && s.busCurrentA !== null) powers.push(s.busVoltageV * s.busCurrentA);
    else missingFieldCount++;
  }

  return {
    sampleCount: samples.length,
    missingFieldCount,
    altitudeM: computeStats(altitudes),
    airspeedKmh: computeStats(airspeeds),
    equipmentTempC: computeStats(temps),
    busPowerW: computeStats(powers),
    markers,
  };
}

function samplesToCsv(samples) {
  const header =
    'timestampMs,phase,altitudeM,verticalSpeedMs,airspeedKmh,pitchDeg,rollDeg,equipmentTempC,busVoltageV,busCurrentA,busPowerW\n';
  const rows = samples.map((s) =>
    [
      s.timestampMs,
      s.phase,
      s.altitudeM ?? '',
      s.verticalSpeedMs ?? '',
      s.airspeedKmh ?? '',
      s.pitchDeg ?? '',
      s.rollDeg ?? '',
      s.equipmentTempC ?? '',
      s.busVoltageV ?? '',
      s.busCurrentA ?? '',
      s.busPowerW ?? '',
    ].join(',')
  );
  return header + rows.join('\n') + (rows.length ? '\n' : '');
}

module.exports = {
  DEFAULT_THRESHOLDS,
  validateSample,
  normalizeSample,
  evaluateSampleMarkers,
  computeSessionSummary,
  samplesToCsv,
};
