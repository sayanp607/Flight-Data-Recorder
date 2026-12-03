#pragma once

#include <cstdint>
#include <optional>
#include <string>
#include <vector>

namespace fdr {

enum class FlightPhase {
    TAXI,
    CLIMB,
    CRUISE,
    DESCENT,
    LANDING
};

enum class SessionStatus {
    CREATED,
    RECORDING,
    PAUSED,
    COMPLETED,
    INCOMPLETE
};

struct FlightSample {
    std::int64_t timestampMs = 0;
    FlightPhase phase = FlightPhase::CLIMB;
    std::optional<double> altitudeM;
    std::optional<double> verticalSpeedMs;
    std::optional<double> airspeedKmh;
    std::optional<double> pitchDeg;
    std::optional<double> rollDeg;
    std::optional<double> equipmentTempC;
    std::optional<double> busVoltageV;
    std::optional<double> busCurrentA;
};

struct EventMarker {
    std::string id;
    std::int64_t timestampMs = 0;
    std::string type;       // THRESHOLD, DROPOUT, USER_NOTE
    std::string severity;   // INFO, WARNING, CRITICAL
    std::string message;
};

struct MetricStats {
    double min = 0.0;
    double max = 0.0;
    double avg = 0.0;
    std::size_t count = 0;
};

struct SessionSummary {
    std::size_t sampleCount = 0;
    std::size_t missingFieldCount = 0;
    MetricStats altitudeM;
    MetricStats airspeedKmh;
    MetricStats equipmentTempC;
    MetricStats busPowerW;
    std::vector<EventMarker> markers;
};

inline std::string toString(FlightPhase p) {
    switch (p) {
        case FlightPhase::TAXI: return "TAXI";
        case FlightPhase::CLIMB: return "CLIMB";
        case FlightPhase::CRUISE: return "CRUISE";
        case FlightPhase::DESCENT: return "DESCENT";
        case FlightPhase::LANDING: return "LANDING";
    }
    return "CLIMB";
}

inline std::string toString(SessionStatus s) {
    switch (s) {
        case SessionStatus::CREATED: return "CREATED";
        case SessionStatus::RECORDING: return "RECORDING";
        case SessionStatus::PAUSED: return "PAUSED";
        case SessionStatus::COMPLETED: return "COMPLETED";
        case SessionStatus::INCOMPLETE: return "INCOMPLETE";
    }
    return "CREATED";
}

} // namespace fdr
