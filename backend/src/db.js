const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

class FlightRecorderDatabase {
  constructor(dbPath) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.#initSchema();
  }

  #initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS flight_sessions (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        scenario TEXT NOT NULL,
        seed INTEGER NOT NULL,
        interval_ms INTEGER NOT NULL,
        status TEXT NOT NULL,
        created_at_ms INTEGER NOT NULL,
        updated_at_ms INTEGER NOT NULL,
        last_committed_ts_ms INTEGER DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS flight_samples (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        timestamp_ms INTEGER NOT NULL,
        phase TEXT NOT NULL,
        altitude_m REAL,
        vertical_speed_ms REAL,
        airspeed_kmh REAL,
        pitch_deg REAL,
        roll_deg REAL,
        equipment_temp_c REAL,
        bus_voltage_v REAL,
        bus_current_a REAL,
        bus_power_w REAL
      );

      CREATE INDEX IF NOT EXISTS idx_fdr_samples_session_ts
        ON flight_samples (session_id, timestamp_ms ASC);

      CREATE TABLE IF NOT EXISTS event_markers (
        id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        timestamp_ms INTEGER NOT NULL,
        type TEXT NOT NULL,
        severity TEXT NOT NULL,
        message TEXT NOT NULL,
        PRIMARY KEY (session_id, id)
      );
    `);
  }

  // Mark any sessions left in RECORDING or PAUSED from an interrupted run as INCOMPLETE
  markInterruptedSessionsIncomplete(nowMs = Date.now()) {
    const info = this.db
      .prepare(
        `UPDATE flight_sessions
         SET status = 'INCOMPLETE', updated_at_ms = ?
         WHERE status IN ('RECORDING', 'PAUSED')`
      )
      .run(nowMs);
    return info.changes;
  }

  createSession({ id, name, scenario, seed, intervalMs, createdAtMs }) {
    this.db
      .prepare(
        `INSERT INTO flight_sessions (
           id, name, scenario, seed, interval_ms, status, created_at_ms, updated_at_ms, last_committed_ts_ms
         ) VALUES (?, ?, ?, ?, ?, 'CREATED', ?, ?, 0)`
      )
      .run(id, name, scenario, seed, intervalMs, createdAtMs, createdAtMs);
    return this.getSession(id);
  }

  updateSessionStatus(id, status, updatedAtMs = Date.now()) {
    this.db
      .prepare(`UPDATE flight_sessions SET status = ?, updated_at_ms = ? WHERE id = ?`)
      .run(status, updatedAtMs, id);
    return this.getSession(id);
  }

  getSession(id) {
    return (
      this.db
        .prepare(
          `SELECT id, name, scenario, seed, interval_ms AS intervalMs, status,
                  created_at_ms AS createdAtMs, updated_at_ms AS updatedAtMs,
                  last_committed_ts_ms AS lastCommittedTsMs,
                  (SELECT COUNT(*) FROM flight_samples WHERE session_id = flight_sessions.id) AS sampleCount
           FROM flight_sessions WHERE id = ?`
        )
        .get(id) || null
    );
  }

  listSessions() {
    return this.db
      .prepare(
        `SELECT id, name, scenario, seed, interval_ms AS intervalMs, status,
                created_at_ms AS createdAtMs, updated_at_ms AS updatedAtMs,
                last_committed_ts_ms AS lastCommittedTsMs,
                (SELECT COUNT(*) FROM flight_samples WHERE session_id = flight_sessions.id) AS sampleCount
         FROM flight_sessions
         ORDER BY created_at_ms DESC`
      )
      .all();
  }

  insertSample(sessionId, sample) {
    this.db
      .prepare(
        `INSERT INTO flight_samples (
           session_id, timestamp_ms, phase, altitude_m, vertical_speed_ms, airspeed_kmh,
           pitch_deg, roll_deg, equipment_temp_c, bus_voltage_v, bus_current_a, bus_power_w
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        sessionId,
        sample.timestampMs,
        sample.phase,
        sample.altitudeM,
        sample.verticalSpeedMs,
        sample.airspeedKmh,
        sample.pitchDeg,
        sample.rollDeg,
        sample.equipmentTempC,
        sample.busVoltageV,
        sample.busCurrentA,
        sample.busPowerW
      );

    this.db
      .prepare(`UPDATE flight_sessions SET last_committed_ts_ms = ?, updated_at_ms = ? WHERE id = ?`)
      .run(sample.timestampMs, Date.now(), sessionId);
  }

  insertMarker(sessionId, marker) {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO event_markers (id, session_id, timestamp_ms, type, severity, message)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(marker.id, sessionId, marker.timestampMs, marker.type, marker.severity, marker.message);
  }

  getSamples(sessionId, { offset = 0, limit = 1000, fromMs = null, toMs = null } = {}) {
    const clauses = ['session_id = ?'];
    const params = [sessionId];
    if (fromMs !== null) {
      clauses.push('timestamp_ms >= ?');
      params.push(fromMs);
    }
    if (toMs !== null) {
      clauses.push('timestamp_ms <= ?');
      params.push(toMs);
    }
    params.push(Math.max(1, Math.min(Number(limit) || 1000, 5000)));
    params.push(Math.max(0, Number(offset) || 0));

    return this.db
      .prepare(
        `SELECT timestamp_ms AS timestampMs, phase,
                altitude_m AS altitudeM, vertical_speed_ms AS verticalSpeedMs,
                airspeed_kmh AS airspeedKmh, pitch_deg AS pitchDeg, roll_deg AS rollDeg,
                equipment_temp_c AS equipmentTempC, bus_voltage_v AS busVoltageV,
                bus_current_a AS busCurrentA, bus_power_w AS busPowerW
         FROM flight_samples
         WHERE ${clauses.join(' AND ')}
         ORDER BY timestamp_ms ASC, id ASC
         LIMIT ? OFFSET ?`
      )
      .all(...params);
  }

  getMarkers(sessionId) {
    return this.db
      .prepare(
        `SELECT id, timestamp_ms AS timestampMs, type, severity, message
         FROM event_markers
         WHERE session_id = ?
         ORDER BY timestamp_ms ASC`
      )
      .all(sessionId);
  }

  close() {
    this.db.close();
  }
}

module.exports = { FlightRecorderDatabase };
