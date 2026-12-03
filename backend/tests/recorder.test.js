const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const { FlightRecorderDatabase } = require('../src/db');
const {
  validateSample,
  normalizeSample,
  evaluateSampleMarkers,
  computeSessionSummary,
  samplesToCsv,
} = require('../src/recorder');

test('Records monotonically increasing timestamps and rejects non-monotonic', () => {
  assert.equal(validateSample({ timestampMs: 1000, airspeedKmh: 200 }, 0), '');
  assert.equal(validateSample({ timestampMs: 900, airspeedKmh: 200 }, 1000), 'Non-monotonic timestampMs');
  assert.equal(validateSample({ timestampMs: 1000, airspeedKmh: 200 }, 1000), 'Non-monotonic timestampMs');
});

test('Missing sensor values stay explicitly null, not silently converted to 0', () => {
  const db = new FlightRecorderDatabase(':memory:');
  db.createSession({
    id: 'FLT-NULL',
    name: 'Dropout Flight',
    scenario: 'sensor_dropout',
    seed: 42,
    intervalMs: 500,
    createdAtMs: 1000,
  });
  db.updateSessionStatus('FLT-NULL', 'RECORDING');

  const normalized = normalizeSample({
    timestampMs: 2000,
    phase: 'CRUISE',
    altitudeM: null,
    verticalSpeedMs: null,
    airspeedKmh: 410,
    pitchDeg: 1.0,
    rollDeg: 0.0,
    equipmentTempC: 45.0,
    busVoltageV: 28.0,
    busCurrentA: 2.0,
  });
  db.insertSample('FLT-NULL', normalized);

  const stored = db.getSamples('FLT-NULL');
  assert.equal(stored.length, 1);
  assert.equal(stored[0].altitudeM, null);
  assert.equal(stored[0].verticalSpeedMs, null);

  let seq = 1;
  const markers = evaluateSampleMarkers(normalized, undefined, () => seq++);
  assert.equal(markers[0].type, 'DROPOUT');

  const csv = samplesToCsv(stored);
  assert.ok(csv.includes('2000,CRUISE,,,410,'));
  assert.equal(csv.trim().split('\n').length - 1, stored.length);
  db.close();
});

test('Interrupted session is marked INCOMPLETE on restart and can still be inspected', () => {
  const tmpFile = path.join(os.tmpdir(), `fdr-test-${Date.now()}.db`);
  try {
    const db1 = new FlightRecorderDatabase(tmpFile);
    db1.createSession({
      id: 'FLT-INT',
      name: 'Crash Test',
      scenario: 'normal_climb',
      seed: 1,
      intervalMs: 500,
      createdAtMs: 1000,
    });
    db1.updateSessionStatus('FLT-INT', 'RECORDING');
    db1.insertSample(
      'FLT-INT',
      normalizeSample({
        timestampMs: 1500,
        phase: 'CLIMB',
        altitudeM: 450,
        verticalSpeedMs: 6,
        airspeedKmh: 250,
        pitchDeg: 7,
        rollDeg: 0,
        equipmentTempC: 42,
        busVoltageV: 28,
        busCurrentA: 2,
      })
    );
    db1.close();

    const db2 = new FlightRecorderDatabase(tmpFile);
    const changed = db2.markInterruptedSessionsIncomplete(3000);
    assert.equal(changed, 1);
    const session = db2.getSession('FLT-INT');
    assert.equal(session.status, 'INCOMPLETE');
    assert.equal(db2.getSamples('FLT-INT').length, 1);
    const summary = computeSessionSummary(db2.getSamples('FLT-INT'), db2.getMarkers('FLT-INT'));
    assert.equal(summary.sampleCount, 1);
    assert.equal(summary.altitudeM.avg, 450);
    db2.close();
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});
