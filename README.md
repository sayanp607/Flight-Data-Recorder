# Embedded Flight Data Recorder Simulator

> **IMPORTANT — EDUCATIONAL SIMULATION ONLY**: This is a **software-only** educational simulation of a flight data recorder. All flight parameters (altitude, airspeed, pitch, roll, equipment temperature, bus voltage/current) are synthetic and simplified. Not connected to real aircraft or certified hardware.

## Features

- **Flight Session Manager**: Create, start, pause, resume, stop, and name simulated flight sessions.
- **Deterministic Flight Simulator (`simulator/`)**: Seeded generator for 5 scenarios (`normal_climb`, `rapid_descent`, `temp_excursion`, `power_fluctuation`, `sensor_dropout`).
- **Missing-Data Integrity**: Unavailable sensor readings remain explicitly `null` (never silently converted to `0`), and `DROPOUT` event markers are recorded.
- **Interrupted Session Recovery**: Any session left in `RECORDING` or `PAUSED` when the backend restarts is automatically marked `INCOMPLETE` and remains inspectable.
- **Replay & Analytics (`frontend/`)**: Replay recorded sessions at `0.5x`, `1x`, `2x`, or `4x` speed with a timeline scrubber, SVG time-series charts, min/max/avg statistics, user annotations, and CSV/JSON export.

## Quick Start

1. **Build the frontend**:
   ```bash
   cd flight-data-recorder/frontend
   npm install
   npm run build
   ```
2. **Start the backend** (port `8081`):
   ```bash
   cd ../backend
   npm start
   ```
3. Open **http://localhost:8081** in your browser.

## Automated Tests

```bash
# Backend + SQLite acceptance tests
cd flight-data-recorder/backend
npm test

# C++17 core tests (requires CMake + C++17 compiler)
cd flight-data-recorder
cmake -S . -B build
cmake --build build
ctest --test-dir build --output-on-failure
```
