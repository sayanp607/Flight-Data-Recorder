# Architecture — Embedded Flight Data Recorder Simulator

> **Educational Simulation Only**: Simplified synthetic flight parameters and software-only recorder pipeline.

## Pipeline

```
Flight Scenario (Python) -> Input Validation -> Monotonic Timestamping -> SQLite Recorder -> Replay & Analytics UI
```

## Session Lifecycle

`CREATED` -> `RECORDING` <-> `PAUSED` -> `COMPLETED` (or `INCOMPLETE` if interrupted before finalizing).
