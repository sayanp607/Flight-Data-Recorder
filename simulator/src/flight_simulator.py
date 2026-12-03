#!/usr/bin/env python3
"""
Deterministic Synthetic Flight Parameter Simulator (Software-Only).

Generates newline-delimited JSON FlightSample packets for the Embedded Flight
Data Recorder Simulator. Missing sensor readings are emitted as JSON null
(never silently converted to 0).

EDUCATIONAL SIMULATION ONLY. Simplified flight model, not real aircraft data.
"""

import argparse
import json
import math
import random
import sys
import time
from typing import Any, Dict, Optional


def generate_sample(tick: int, scenario: str, rng: random.Random, timestamp_ms: int) -> Dict[str, Any]:
    phase = "CLIMB"
    altitude: Optional[float] = 400.0 + tick * 18.0 + rng.uniform(-1.5, 1.5)
    vspeed: Optional[float] = 6.2 + math.sin(tick * 0.25) * 0.6 + rng.uniform(-0.2, 0.2)
    airspeed: Optional[float] = 240.0 + min(tick * 4.5, 220.0) + rng.uniform(-1.5, 1.5)
    pitch: Optional[float] = 7.5 + math.sin(tick * 0.2) * 1.2
    roll: Optional[float] = math.sin(tick * 0.15) * 2.5
    temp: Optional[float] = 42.0 + min(tick * 0.25, 12.0) + rng.uniform(-0.2, 0.2)
    bus_v: Optional[float] = 28.0 + rng.uniform(-0.08, 0.08)
    bus_i: Optional[float] = 2.1 + math.sin(tick * 0.3) * 0.15 + rng.uniform(-0.04, 0.04)

    if tick < 3:
        phase = "TAXI"
        altitude = 12.0 + rng.uniform(-0.2, 0.2)
        vspeed = 0.0
        airspeed = 25.0 + tick * 12.0
        pitch = 0.2
        roll = 0.0
    elif tick > 22:
        phase = "CRUISE"
        vspeed = 0.2 + rng.uniform(-0.3, 0.3)
        pitch = 1.5

    if scenario == "rapid_descent":
        phase = "DESCENT"
        altitude = max(200.0, 4200.0 - tick * 55.0 + rng.uniform(-2.0, 2.0))
        vspeed = -18.5 - (tick % 4) * 1.2 if tick >= 3 else -6.0
        airspeed = 390.0 + rng.uniform(-3.0, 3.0)
        pitch = -6.5
        if altitude <= 250.0:
            phase = "LANDING"
            vspeed = -2.5
    elif scenario == "temp_excursion":
        temp = 52.0 + min(tick * 3.1, 32.0) + rng.uniform(-0.3, 0.3)
    elif scenario == "power_fluctuation":
        if 3 <= (tick % 10) <= 6:
            bus_v = 23.6 + rng.uniform(-0.4, 0.3)
            bus_i = 4.2 + rng.uniform(-0.2, 0.3)
    elif scenario == "sensor_dropout":
        if 4 <= (tick % 12) <= 7:
            altitude = None
            vspeed = None
        if 6 <= (tick % 12) <= 8:
            temp = None

    def r(val: Optional[float], digits: int = 2) -> Optional[float]:
        return None if val is None else round(val, digits)

    return {
        "timestampMs": timestamp_ms,
        "phase": phase,
        "altitudeM": r(altitude, 2),
        "verticalSpeedMs": r(vspeed, 2),
        "airspeedKmh": r(airspeed, 2),
        "pitchDeg": r(pitch, 2),
        "rollDeg": r(roll, 2),
        "equipmentTempC": r(temp, 2),
        "busVoltageV": r(bus_v, 3),
        "busCurrentA": r(bus_i, 3),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Deterministic Flight Parameter Simulator")
    parser.add_argument(
        "--scenario",
        default="normal_climb",
        choices=["normal_climb", "rapid_descent", "temp_excursion", "power_fluctuation", "sensor_dropout"],
    )
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--interval-ms", type=int, default=500)
    parser.add_argument("--ticks", type=int, default=0, help="0 = stream continuously")
    args = parser.parse_args()

    rng = random.Random(args.seed)
    tick = 0

    try:
        while args.ticks == 0 or tick < args.ticks:
            now_ms = int(time.time() * 1000)
            pkt = generate_sample(tick, args.scenario, rng, now_ms)
            sys.stdout.write(json.dumps(pkt) + "\n")
            sys.stdout.flush()
            tick += 1
            if args.ticks == 0 or tick < args.ticks:
                time.sleep(args.interval_ms / 1000.0)
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
