const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { URL } = require('node:url');

const { FlightRecorderDatabase } = require('./db');
const {
  DEFAULT_THRESHOLDS,
  validateSample,
  normalizeSample,
  evaluateSampleMarkers,
  computeSessionSummary,
  samplesToCsv,
} = require('./recorder');
const { SimpleWebSocketHub } = require('./ws');

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const SCENARIOS_PATH = path.join(ROOT_DIR, 'simulator', 'scenarios', 'scenarios.json');
const SIMULATOR_SCRIPT = path.join(ROOT_DIR, 'simulator', 'src', 'flight_simulator.py');
const DB_PATH = process.env.FDR_DB_PATH || path.join(ROOT_DIR, 'data', 'fdr.db');
const FRONTEND_DIST = path.join(ROOT_DIR, 'frontend', 'dist');
const PORT = Number(process.env.PORT || 8081);

function createApp(dbPath = DB_PATH) {
  const scenariosConfig = JSON.parse(fs.readFileSync(SCENARIOS_PATH, 'utf8'));
  const db = new FlightRecorderDatabase(dbPath);
  db.markInterruptedSessionsIncomplete();
  const wsHub = new SimpleWebSocketHub();

  let activeSim = null;
  let activeSessionId = null;
  let simBuffer = '';
  let markerSeq = 1;

  function stopSimulatorProcess() {
    if (activeSim) {
      activeSim.kill();
      activeSim = null;
    }
    simBuffer = '';
  }

  function ingestForSession(sessionId, rawSample) {
    const session = db.getSession(sessionId);
    if (!session || session.status !== 'RECORDING') {
      return { accepted: false, error: 'Session is not recording' };
    }
    const err = validateSample(rawSample, session.lastCommittedTsMs || 0);
    if (err) {
      return { accepted: false, error: err };
    }
    const sample = normalizeSample(rawSample);
    db.insertSample(sessionId, sample);
    const markers = evaluateSampleMarkers(sample, DEFAULT_THRESHOLDS, () => markerSeq++);
    for (const m of markers) {
      db.insertMarker(sessionId, m);
    }
    wsHub.broadcast('sample', { sessionId, sample, markers });
    return { accepted: true, sample, markers };
  }

  function startRecording(sessionId) {
    const session = db.getSession(sessionId);
    if (!session) return null;
    if (activeSessionId && activeSessionId !== sessionId) {
      const prev = db.getSession(activeSessionId);
      if (prev && prev.status === 'RECORDING') {
        db.updateSessionStatus(activeSessionId, 'PAUSED');
      }
      stopSimulatorProcess();
    }

    stopSimulatorProcess();
    const updated = db.updateSessionStatus(sessionId, 'RECORDING');
    activeSessionId = sessionId;

    const pythonCmd = process.env.PYTHON_BIN || 'python';
    activeSim = spawn(
      pythonCmd,
      [
        SIMULATOR_SCRIPT,
        '--scenario',
        session.scenario,
        '--seed',
        String(session.seed),
        '--interval-ms',
        String(session.intervalMs),
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    wsHub.broadcast('session', updated);

    activeSim.stdout.on('data', (chunk) => {
      simBuffer += chunk.toString('utf8');
      const lines = simBuffer.split(/\r?\n/);
      simBuffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const pkt = JSON.parse(line);
          ingestForSession(sessionId, pkt);
        } catch (err) {
          console.error('[fdr-sim parse]', err.message);
        }
      }
    });

    activeSim.stderr.on('data', (chunk) => {
      console.error('[fdr-sim]', chunk.toString('utf8').trim());
    });

    activeSim.on('exit', () => {
      activeSim = null;
    });

    return updated;
  }

  function pauseRecording(sessionId) {
    if (activeSessionId === sessionId) {
      stopSimulatorProcess();
      activeSessionId = null;
    }
    const updated = db.updateSessionStatus(sessionId, 'PAUSED');
    if (updated) wsHub.broadcast('session', updated);
    return updated;
  }

  function stopRecording(sessionId) {
    if (activeSessionId === sessionId) {
      stopSimulatorProcess();
      activeSessionId = null;
    }
    const updated = db.updateSessionStatus(sessionId, 'COMPLETED');
    if (updated) wsHub.broadcast('session', updated);
    return updated;
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    try {
      if (req.method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { status: 'ok', simulationOnly: true });
      }

      if (req.method === 'GET' && pathname === '/api/scenarios') {
        return sendJson(res, 200, { scenarios: scenariosConfig.scenarios });
      }

      if (req.method === 'GET' && pathname === '/api/flights') {
        return sendJson(res, 200, { flights: db.listSessions() });
      }

      if (req.method === 'POST' && pathname === '/api/flights') {
        const body = await readJsonBody(req);
        const scenario = body.scenario || 'normal_climb';
        if (!scenariosConfig.scenarios.some((s) => s.id === scenario)) {
          return sendJson(res, 400, { error: `Unknown scenario: ${scenario}` });
        }
        const id = `FLT-${Date.now().toString(36).toUpperCase()}`;
        const name = (body.name || `${scenario} (${id})`).trim();
        const seed = Number.isFinite(Number(body.seed)) ? Number(body.seed) : 42;
        const intervalMs = Number.isFinite(Number(body.intervalMs))
          ? Math.max(150, Math.min(Number(body.intervalMs), 5000))
          : 500;
        const session = db.createSession({
          id,
          name,
          scenario,
          seed,
          intervalMs,
          createdAtMs: Date.now(),
        });
        return sendJson(res, 201, { flight: session });
      }

      const startMatch = /^\/api\/flights\/([^/]+)\/start$/.exec(pathname);
      if (req.method === 'POST' && startMatch) {
        const flight = startRecording(decodeURIComponent(startMatch[1]));
        if (!flight) return sendJson(res, 404, { error: 'Flight session not found' });
        return sendJson(res, 200, { flight });
      }

      const pauseMatch = /^\/api\/flights\/([^/]+)\/pause$/.exec(pathname);
      if (req.method === 'POST' && pauseMatch) {
        const id = decodeURIComponent(pauseMatch[1]);
        if (!db.getSession(id)) return sendJson(res, 404, { error: 'Flight session not found' });
        return sendJson(res, 200, { flight: pauseRecording(id) });
      }

      const stopMatch = /^\/api\/flights\/([^/]+)\/stop$/.exec(pathname);
      if (req.method === 'POST' && stopMatch) {
        const id = decodeURIComponent(stopMatch[1]);
        if (!db.getSession(id)) return sendJson(res, 404, { error: 'Flight session not found' });
        return sendJson(res, 200, { flight: stopRecording(id) });
      }

      const samplesMatch = /^\/api\/flights\/([^/]+)\/samples$/.exec(pathname);
      if (req.method === 'GET' && samplesMatch) {
        const id = decodeURIComponent(samplesMatch[1]);
        const session = db.getSession(id);
        if (!session) return sendJson(res, 404, { error: 'Flight session not found' });
        const offset = Number(url.searchParams.get('offset') || 0);
        const limit = Number(url.searchParams.get('limit') || 2000);
        const fromMs = url.searchParams.has('fromMs') ? Number(url.searchParams.get('fromMs')) : null;
        const toMs = url.searchParams.has('toMs') ? Number(url.searchParams.get('toMs')) : null;
        return sendJson(res, 200, {
          flight: session,
          samples: db.getSamples(id, { offset, limit, fromMs, toMs }),
          markers: db.getMarkers(id),
        });
      }

      const summaryMatch = /^\/api\/flights\/([^/]+)\/summary$/.exec(pathname);
      if (req.method === 'GET' && summaryMatch) {
        const id = decodeURIComponent(summaryMatch[1]);
        const session = db.getSession(id);
        if (!session) return sendJson(res, 404, { error: 'Flight session not found' });
        const samples = db.getSamples(id, { limit: 5000 });
        const markers = db.getMarkers(id);
        return sendJson(res, 200, {
          flight: session,
          summary: computeSessionSummary(samples, markers),
        });
      }

      const markerMatch = /^\/api\/flights\/([^/]+)\/markers$/.exec(pathname);
      if (req.method === 'POST' && markerMatch) {
        const id = decodeURIComponent(markerMatch[1]);
        const session = db.getSession(id);
        if (!session) return sendJson(res, 404, { error: 'Flight session not found' });
        const body = await readJsonBody(req);
        const marker = {
          id: `USR-${Date.now().toString(36)}-${markerSeq++}`,
          timestampMs: Number(body.timestampMs) || Date.now(),
          type: 'USER_NOTE',
          severity: 'INFO',
          message: String(body.message || 'User observation').slice(0, 240),
        };
        db.insertMarker(id, marker);
        wsHub.broadcast('marker', { sessionId: id, marker });
        return sendJson(res, 201, { marker });
      }

      const exportMatch = /^\/api\/flights\/([^/]+)\/export$/.exec(pathname);
      if (req.method === 'GET' && exportMatch) {
        const id = decodeURIComponent(exportMatch[1]);
        const session = db.getSession(id);
        if (!session) return sendJson(res, 404, { error: 'Flight session not found' });
        const format = (url.searchParams.get('format') || 'csv').toLowerCase();
        const samples = db.getSamples(id, { limit: 5000 });
        if (format === 'json') {
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': `attachment; filename="${id}.json"`,
          });
          res.end(JSON.stringify({ flight: session, samples, markers: db.getMarkers(id) }, null, 2));
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${id}.csv"`,
        });
        res.end(samplesToCsv(samples));
        return;
      }

      if (!pathname.startsWith('/api/') && fs.existsSync(FRONTEND_DIST)) {
        return serveStatic(FRONTEND_DIST, pathname, res);
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
  });

  wsHub.attach(server);

  function closeAll() {
    stopSimulatorProcess();
    db.close();
  }

  return { server, db, ingestForSession, startRecording, pauseRecording, stopRecording, closeAll };
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) reject(new Error('Payload too large'));
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(distDir, reqPath, res) {
  const safePath = path.normalize(reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, ''));
  let filePath = path.join(distDir, safePath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(distDir, 'index.html');
  }
  const ext = path.extname(filePath).toLowerCase();
  const mime =
    {
      '.html': 'text/html; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
    }[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': mime });
  fs.createReadStream(filePath).pipe(res);
}

if (require.main === module) {
  const app = createApp();
  app.server.listen(PORT, () => {
    console.log(`Embedded Flight Data Recorder backend listening on http://localhost:${PORT}`);
  });
  const shutdown = () => {
    app.closeAll();
    app.server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { createApp };
