import React from 'react';
import {
  EventMarker,
  FlightSample,
  FlightSession,
  ScenarioInfo,
  SessionSummary,
} from './types';
import { ReplayChart } from './components/ReplayChart';

function fmt(val: number | null | undefined, unit: string, digits = 1): string {
  if (val === null || val === undefined) return 'MISSING (null)';
  return `${val.toFixed(digits)} ${unit}`;
}

export const App: React.FC = () => {
  const [scenarios, setScenarios] = React.useState<ScenarioInfo[]>([]);
  const [flights, setFlights] = React.useState<FlightSession[]>([]);
  const [selectedId, setSelectedId] = React.useState<string>('');
  const [samples, setSamples] = React.useState<FlightSample[]>([]);
  const [markers, setMarkers] = React.useState<EventMarker[]>([]);
  const [summary, setSummary] = React.useState<SessionSummary | null>(null);

  // Create session form
  const [newName, setNewName] = React.useState<string>('Demo Flight 01');
  const [newScenario, setNewScenario] = React.useState<string>('normal_climb');
  const [newSeed, setNewSeed] = React.useState<number>(42);
  const [noteInput, setNoteInput] = React.useState<string>('');

  // Replay controls
  const [replayPlaying, setReplayPlaying] = React.useState<boolean>(false);
  const [replaySpeed, setReplaySpeed] = React.useState<number>(1);
  const [cursorIndex, setCursorIndex] = React.useState<number>(0);

  const loadFlights = React.useCallback(async () => {
    const [scRes, flRes] = await Promise.all([fetch('/api/scenarios'), fetch('/api/flights')]);
    const scData = await scRes.json();
    const flData = await flRes.json();
    setScenarios(scData.scenarios || []);
    const list: FlightSession[] = flData.flights || [];
    setFlights(list);
    if (!selectedId && list.length > 0) {
      setSelectedId(list[0].id);
    }
  }, [selectedId]);

  const loadSessionDetails = React.useCallback(async (id: string) => {
    if (!id) return;
    const [smpRes, sumRes] = await Promise.all([
      fetch(`/api/flights/${encodeURIComponent(id)}/samples`),
      fetch(`/api/flights/${encodeURIComponent(id)}/summary`),
    ]);
    if (!smpRes.ok || !sumRes.ok) return;
    const smpData = await smpRes.json();
    const sumData = await sumRes.json();
    setSamples(smpData.samples || []);
    setMarkers(smpData.markers || []);
    setSummary(sumData.summary || null);
    setCursorIndex((smpData.samples || []).length ? (smpData.samples || []).length - 1 : 0);
  }, []);

  React.useEffect(() => {
    loadFlights();
  }, [loadFlights]);

  React.useEffect(() => {
    if (selectedId) {
      setReplayPlaying(false);
      loadSessionDetails(selectedId);
    }
  }, [selectedId, loadSessionDetails]);

  // WebSocket live updates during recording
  React.useEffect(() => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    ws.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data);
        if (parsed.type === 'sample') {
          const { sessionId, sample, markers: newMarkers } = parsed.data;
          if (sessionId === selectedId) {
            setSamples((prev) => {
              const next = [...prev, sample];
              setCursorIndex(next.length - 1);
              return next;
            });
            if (newMarkers?.length) {
              setMarkers((prev) => [...prev, ...newMarkers]);
            }
            fetch(`/api/flights/${encodeURIComponent(sessionId)}/summary`)
              .then((r) => r.json())
              .then((d) => setSummary(d.summary))
              .catch(() => {});
          }
          setFlights((prev) =>
            prev.map((f) => (f.id === sessionId ? { ...f, sampleCount: f.sampleCount + 1 } : f))
          );
        } else if (parsed.type === 'session') {
          const updated: FlightSession = parsed.data;
          setFlights((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
        } else if (parsed.type === 'marker') {
          if (parsed.data.sessionId === selectedId) {
            setMarkers((prev) => [...prev, parsed.data.marker]);
          }
        }
      } catch {
        // Ignore malformed frame
      }
    };
    return () => ws.close();
  }, [selectedId]);

  // Replay timer (0.5x, 1x, 2x, 4x)
  React.useEffect(() => {
    if (!replayPlaying || samples.length === 0) return;
    const baseMs = selectedFlight?.intervalMs || 500;
    const stepMs = Math.max(50, Math.round(baseMs / replaySpeed));
    const timer = setInterval(() => {
      setCursorIndex((prev) => {
        if (prev + 1 >= samples.length) {
          setReplayPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, stepMs);
    return () => clearInterval(timer);
  }, [replayPlaying, replaySpeed, samples.length]);

  const selectedFlight = flights.find((f) => f.id === selectedId) || null;
  const activeSample = samples[cursorIndex] || null;

  const handleCreateFlight = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/flights', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: newName || 'Simulated Flight',
        scenario: newScenario,
        seed: newSeed,
        intervalMs: 500,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setFlights((prev) => [data.flight, ...prev]);
      setSelectedId(data.flight.id);
    }
  };

  const handleSessionAction = async (action: 'start' | 'pause' | 'stop') => {
    if (!selectedId) return;
    const res = await fetch(`/api/flights/${encodeURIComponent(selectedId)}/${action}`, {
      method: 'POST',
    });
    if (res.ok) {
      const data = await res.json();
      setFlights((prev) => prev.map((f) => (f.id === data.flight.id ? data.flight : f)));
      loadSessionDetails(selectedId);
    }
  };

  const handleAddMarker = async () => {
    if (!selectedId || !noteInput.trim()) return;
    await fetch(`/api/flights/${encodeURIComponent(selectedId)}/markers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        timestampMs: activeSample?.timestampMs || Date.now(),
        message: noteInput.trim(),
      }),
    });
    setNoteInput('');
  };

  return (
    <div className="app-shell">
      <div className="disclaimer-banner">
        <strong>EDUCATIONAL SIMULATION ONLY</strong> — Simplified synthetic flight parameters and recorder logic.
        Not connected to real aircraft, avionics buses, or certified flight data recorders.
      </div>

      <header className="top-bar">
        <div>
          <h1>Embedded Flight Data Recorder Simulator</h1>
          <p className="subtitle">
            Deterministic flight parameter ingestion, SQLite session logging, replay &amp; post-run analytics
          </p>
        </div>
        {selectedFlight && (
          <div className="export-actions">
            <a
              className="btn-link"
              href={`/api/flights/${encodeURIComponent(selectedFlight.id)}/export?format=csv`}
              download
            >
              Export CSV
            </a>
            <a
              className="btn-link"
              href={`/api/flights/${encodeURIComponent(selectedFlight.id)}/export?format=json`}
              download
            >
              Export JSON
            </a>
          </div>
        )}
      </header>

      <section className="panel">
        <form className="create-row" onSubmit={handleCreateFlight}>
          <div className="field">
            <label htmlFor="flight-name">Flight Session Name</label>
            <input
              id="flight-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Demo Flight 01"
            />
          </div>
          <div className="field">
            <label htmlFor="flight-scenario">Scenario</label>
            <select
              id="flight-scenario"
              value={newScenario}
              onChange={(e) => setNewScenario(e.target.value)}
            >
              {scenarios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field small">
            <label htmlFor="flight-seed">Seed</label>
            <input
              id="flight-seed"
              type="number"
              value={newSeed}
              onChange={(e) => setNewSeed(Number(e.target.value) || 0)}
            />
          </div>
          <button type="submit" className="btn-primary">
            + Create Session
          </button>
        </form>
      </section>

      <div className="main-grid">
        <aside className="panel sessions-list">
          <h3>Recorded Sessions ({flights.length})</h3>
          {flights.length === 0 ? (
            <p className="muted">No flight sessions yet.</p>
          ) : (
            <ul>
              {flights.map((f) => (
                <li
                  key={f.id}
                  className={`session-item ${f.id === selectedId ? 'active' : ''}`}
                  onClick={() => setSelectedId(f.id)}
                >
                  <div className="session-top">
                    <strong>{f.name}</strong>
                    <span className={`pill status-${f.status.toLowerCase()}`}>{f.status}</span>
                  </div>
                  <div className="session-meta">
                    <span>{f.scenario}</span>
                    <span>{f.sampleCount} samples</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <main className="content-col">
          {selectedFlight ? (
            <>
              <section className="panel control-bar">
                <div>
                  <h3>
                    {selectedFlight.name}{' '}
                    <span className={`pill status-${selectedFlight.status.toLowerCase()}`}>
                      {selectedFlight.status}
                    </span>
                  </h3>
                  <span className="muted">
                    ID: {selectedFlight.id} • Scenario: {selectedFlight.scenario} • Seed: {selectedFlight.seed}
                  </span>
                </div>
                <div className="btn-row">
                  <button
                    className="btn-primary"
                    onClick={() => handleSessionAction('start')}
                    disabled={
                      selectedFlight.status === 'RECORDING' ||
                      selectedFlight.status === 'COMPLETED' ||
                      selectedFlight.status === 'INCOMPLETE'
                    }
                  >
                    {selectedFlight.status === 'PAUSED' ? 'Resume' : 'Start Recording'}
                  </button>
                  <button
                    className="btn-secondary"
                    onClick={() => handleSessionAction('pause')}
                    disabled={selectedFlight.status !== 'RECORDING'}
                  >
                    Pause
                  </button>
                  <button
                    className="btn-danger"
                    onClick={() => handleSessionAction('stop')}
                    disabled={selectedFlight.status !== 'RECORDING' && selectedFlight.status !== 'PAUSED'}
                  >
                    Stop &amp; Finalize
                  </button>
                </div>
              </section>

              <section className="panel replay-bar">
                <div className="replay-controls">
                  <button
                    className="btn-secondary"
                    disabled={samples.length === 0}
                    onClick={() => {
                      if (!replayPlaying && cursorIndex >= samples.length - 1) setCursorIndex(0);
                      setReplayPlaying((p) => !p);
                    }}
                  >
                    {replayPlaying ? '⏸ Pause Replay' : '▶ Replay Session'}
                  </button>
                  <select
                    value={replaySpeed}
                    onChange={(e) => setReplaySpeed(Number(e.target.value))}
                    aria-label="Replay speed"
                  >
                    <option value={0.5}>0.5x Speed</option>
                    <option value={1}>1x Speed</option>
                    <option value={2}>2x Speed</option>
                    <option value={4}>4x Speed</option>
                  </select>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, samples.length - 1)}
                    value={cursorIndex}
                    onChange={(e) => {
                      setReplayPlaying(false);
                      setCursorIndex(Number(e.target.value));
                    }}
                    className="scrubber"
                  />
                  <span className="mono muted">
                    {samples.length ? `${cursorIndex + 1} / ${samples.length}` : '0 / 0'}
                  </span>
                </div>

                {activeSample && (
                  <div className="telemetry-strip">
                    <div className="kpi">
                      <span>Phase</span>
                      <strong>{activeSample.phase}</strong>
                    </div>
                    <div className="kpi">
                      <span>Altitude</span>
                      <strong>{fmt(activeSample.altitudeM, 'm')}</strong>
                    </div>
                    <div className="kpi">
                      <span>Vert Speed</span>
                      <strong>{fmt(activeSample.verticalSpeedMs, 'm/s')}</strong>
                    </div>
                    <div className="kpi">
                      <span>Airspeed</span>
                      <strong>{fmt(activeSample.airspeedKmh, 'km/h')}</strong>
                    </div>
                    <div className="kpi">
                      <span>Pitch / Roll</span>
                      <strong>
                        {activeSample.pitchDeg ?? '—'}° / {activeSample.rollDeg ?? '—'}°
                      </strong>
                    </div>
                    <div className="kpi">
                      <span>Equip Temp</span>
                      <strong>{fmt(activeSample.equipmentTempC, '°C')}</strong>
                    </div>
                    <div className="kpi">
                      <span>Bus Power</span>
                      <strong>{fmt(activeSample.busPowerW, 'W', 2)}</strong>
                    </div>
                  </div>
                )}
              </section>

              <ReplayChart samples={samples} cursorIndex={cursorIndex} />

              {summary && (
                <section className="panel">
                  <h3>Session Summary &amp; Statistics</h3>
                  <div className="summary-grid">
                    <div className="kpi">
                      <span>Total Samples</span>
                      <strong>{summary.sampleCount}</strong>
                    </div>
                    <div className="kpi">
                      <span>Missing Fields</span>
                      <strong>{summary.missingFieldCount}</strong>
                    </div>
                    <div className="kpi">
                      <span>Altitude (Min / Avg / Max)</span>
                      <strong>
                        {summary.altitudeM.min ?? '—'} / {summary.altitudeM.avg ?? '—'} /{' '}
                        {summary.altitudeM.max ?? '—'} m
                      </strong>
                    </div>
                    <div className="kpi">
                      <span>Temp (Min / Avg / Max)</span>
                      <strong>
                        {summary.equipmentTempC.min ?? '—'} / {summary.equipmentTempC.avg ?? '—'} /{' '}
                        {summary.equipmentTempC.max ?? '—'} °C
                      </strong>
                    </div>
                  </div>
                </section>
              )}

              <section className="panel">
                <div className="panel-header">
                  <h3>Event Markers &amp; Annotations ({markers.length})</h3>
                  <div className="note-form">
                    <input
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      placeholder="Add observation at current timestamp..."
                    />
                    <button className="btn-secondary" onClick={handleAddMarker}>
                      + Annotate
                    </button>
                  </div>
                </div>
                {markers.length === 0 ? (
                  <p className="muted">No threshold crossings, dropouts, or user notes recorded.</p>
                ) : (
                  <table className="marker-table">
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Type</th>
                        <th>Severity</th>
                        <th>Timestamp</th>
                        <th>Message</th>
                      </tr>
                    </thead>
                    <tbody>
                      {markers.map((m) => (
                        <tr key={m.id}>
                          <td className="mono">{m.id}</td>
                          <td className="mono">{m.type}</td>
                          <td>
                            <span className={`pill sev-${m.severity.toLowerCase()}`}>{m.severity}</span>
                          </td>
                          <td className="mono">{new Date(m.timestampMs).toLocaleTimeString()}</td>
                          <td>{m.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            </>
          ) : (
            <div className="panel">Select or create a flight session to begin.</div>
          )}
        </main>
      </div>
    </div>
  );
};
