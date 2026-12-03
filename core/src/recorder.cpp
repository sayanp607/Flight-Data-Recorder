#include "fdr/recorder.hpp"

#include <algorithm>
#include <cmath>
#include <limits>
#include <sstream>

namespace fdr {

namespace {

bool isFiniteOpt(const std::optional<double>& v) {
    return !v.has_value() || std::isfinite(*v);
}

void updateStats(MetricStats& stats, double val) {
    if (stats.count == 0) {
        stats.min = val;
        stats.max = val;
        stats.avg = val;
        stats.count = 1;
        return;
    }
    stats.min = std::min(stats.min, val);
    stats.max = std::max(stats.max, val);
    stats.avg = ((stats.avg * static_cast<double>(stats.count)) + val) /
                static_cast<double>(stats.count + 1);
    stats.count += 1;
}

std::string optToStr(const std::optional<double>& v) {
    if (!v.has_value()) return "";
    std::ostringstream oss;
    oss << *v;
    return oss.str();
}

} // namespace

FlightRecorderSession::FlightRecorderSession(
    std::string sessionId,
    std::string name,
    RecorderThresholds thresholds)
    : sessionId_(std::move(sessionId)),
      name_(std::move(name)),
      thresholds_(thresholds) {}

void FlightRecorderSession::start() {
    if (status_ == SessionStatus::CREATED || status_ == SessionStatus::PAUSED) {
        status_ = SessionStatus::RECORDING;
    }
}

void FlightRecorderSession::pause() {
    if (status_ == SessionStatus::RECORDING) {
        status_ = SessionStatus::PAUSED;
    }
}

void FlightRecorderSession::stop() {
    if (status_ == SessionStatus::RECORDING || status_ == SessionStatus::PAUSED ||
        status_ == SessionStatus::CREATED) {
        status_ = SessionStatus::COMPLETED;
    }
}

void FlightRecorderSession::markIncomplete() {
    if (status_ == SessionStatus::RECORDING || status_ == SessionStatus::PAUSED) {
        status_ = SessionStatus::INCOMPLETE;
    }
}

IngestResult FlightRecorderSession::ingestSample(const FlightSample& sample) {
    IngestResult res;
    if (status_ != SessionStatus::RECORDING) {
        res.error = "Session is not in RECORDING state";
        return res;
    }
    if (sample.timestampMs <= 0) {
        res.error = "Invalid timestampMs";
        return res;
    }
    if (lastTimestampMs_ > 0 && sample.timestampMs <= lastTimestampMs_) {
        res.error = "Non-monotonic timestampMs";
        return res;
    }
    if (!isFiniteOpt(sample.altitudeM) || !isFiniteOpt(sample.verticalSpeedMs) ||
        !isFiniteOpt(sample.airspeedKmh) || !isFiniteOpt(sample.pitchDeg) ||
        !isFiniteOpt(sample.rollDeg) || !isFiniteOpt(sample.equipmentTempC) ||
        !isFiniteOpt(sample.busVoltageV) || !isFiniteOpt(sample.busCurrentA)) {
        res.error = "Non-finite sensor value";
        return res;
    }
    if (sample.airspeedKmh.has_value() && *sample.airspeedKmh < 0.0) {
        res.error = "Negative airspeedKmh";
        return res;
    }

    samples_.push_back(sample);
    lastTimestampMs_ = sample.timestampMs;
    res.accepted = true;

    // Missing sensor data detection (explicitly preserved as nullopt, never 0)
    if (!sample.altitudeM.has_value() || !sample.airspeedKmh.has_value() ||
        !sample.equipmentTempC.has_value() || !sample.busVoltageV.has_value()) {
        appendMarker(
            sample.timestampMs,
            "DROPOUT",
            "WARNING",
            "One or more simulated flight parameters unavailable (missing/null)",
            res.generatedMarkers);
    }

    if (sample.verticalSpeedMs.has_value() &&
        *sample.verticalSpeedMs < thresholds_.maxDescentRateMs) {
        appendMarker(
            sample.timestampMs,
            "THRESHOLD",
            "WARNING",
            "Rapid descent rate exceeded demo vertical-speed limit",
            res.generatedMarkers);
    }

    if (sample.equipmentTempC.has_value() &&
        *sample.equipmentTempC > thresholds_.maxEquipmentTempC) {
        appendMarker(
            sample.timestampMs,
            "THRESHOLD",
            "CRITICAL",
            "Equipment temperature exceeded demo limit",
            res.generatedMarkers);
    }

    if (sample.busVoltageV.has_value() && *sample.busVoltageV < thresholds_.minBusVoltageV) {
        appendMarker(
            sample.timestampMs,
            "THRESHOLD",
            "WARNING",
            "Electrical bus voltage sag below demo limit",
            res.generatedMarkers);
    }

    return res;
}

void FlightRecorderSession::addUserMarker(std::int64_t timestampMs, const std::string& message) {
    std::vector<EventMarker> tmp;
    appendMarker(timestampMs, "USER_NOTE", "INFO", message, tmp);
}

void FlightRecorderSession::appendMarker(
    std::int64_t timestampMs,
    const std::string& type,
    const std::string& severity,
    const std::string& message,
    std::vector<EventMarker>& out) {
    EventMarker m;
    m.id = "MRK-" + std::to_string(nextMarkerSeq_++);
    m.timestampMs = timestampMs;
    m.type = type;
    m.severity = severity;
    m.message = message;
    markers_.push_back(m);
    out.push_back(m);
}

SessionSummary FlightRecorderSession::computeSummary() const {
    SessionSummary summary;
    summary.sampleCount = samples_.size();
    summary.markers = markers_;

    for (const auto& s : samples_) {
        if (s.altitudeM.has_value()) updateStats(summary.altitudeM, *s.altitudeM);
        else summary.missingFieldCount++;

        if (s.airspeedKmh.has_value()) updateStats(summary.airspeedKmh, *s.airspeedKmh);
        else summary.missingFieldCount++;

        if (s.equipmentTempC.has_value()) updateStats(summary.equipmentTempC, *s.equipmentTempC);
        else summary.missingFieldCount++;

        if (s.busVoltageV.has_value() && s.busCurrentA.has_value()) {
            updateStats(summary.busPowerW, (*s.busVoltageV) * (*s.busCurrentA));
        } else {
            summary.missingFieldCount++;
        }
    }
    return summary;
}

std::string FlightRecorderSession::exportCsv() const {
    std::ostringstream oss;
    oss << "timestampMs,phase,altitudeM,verticalSpeedMs,airspeedKmh,pitchDeg,rollDeg,equipmentTempC,busVoltageV,busCurrentA\n";
    for (const auto& s : samples_) {
        oss << s.timestampMs << ","
            << toString(s.phase) << ","
            << optToStr(s.altitudeM) << ","
            << optToStr(s.verticalSpeedMs) << ","
            << optToStr(s.airspeedKmh) << ","
            << optToStr(s.pitchDeg) << ","
            << optToStr(s.rollDeg) << ","
            << optToStr(s.equipmentTempC) << ","
            << optToStr(s.busVoltageV) << ","
            << optToStr(s.busCurrentA) << "\n";
    }
    return oss.str();
}

} // namespace fdr
