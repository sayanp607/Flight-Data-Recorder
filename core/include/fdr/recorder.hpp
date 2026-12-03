#pragma once

#include "fdr/types.hpp"

#include <cstdint>
#include <string>
#include <vector>

namespace fdr {

struct RecorderThresholds {
    double maxDescentRateMs = -15.0; // verticalSpeedMs < -15.0 triggers rapid descent warning
    double maxEquipmentTempC = 70.0;
    double minBusVoltageV = 25.0;
    double maxBusCurrentA = 4.5;
};

struct IngestResult {
    bool accepted = false;
    std::string error;
    std::vector<EventMarker> generatedMarkers;
};

class FlightRecorderSession {
public:
    FlightRecorderSession(std::string sessionId, std::string name, RecorderThresholds thresholds = {});

    void start();
    void pause();
    void stop();
    void markIncomplete();

    IngestResult ingestSample(const FlightSample& sample);
    void addUserMarker(std::int64_t timestampMs, const std::string& message);

    const std::string& id() const { return sessionId_; }
    const std::string& name() const { return name_; }
    SessionStatus status() const { return status_; }
    const std::vector<FlightSample>& samples() const { return samples_; }
    const std::vector<EventMarker>& markers() const { return markers_; }

    SessionSummary computeSummary() const;
    std::string exportCsv() const;

private:
    std::string sessionId_;
    std::string name_;
    RecorderThresholds thresholds_;
    SessionStatus status_ = SessionStatus::CREATED;
    std::int64_t lastTimestampMs_ = 0;
    std::uint64_t nextMarkerSeq_ = 1;
    std::vector<FlightSample> samples_;
    std::vector<EventMarker> markers_;

    void appendMarker(
        std::int64_t timestampMs,
        const std::string& type,
        const std::string& severity,
        const std::string& message,
        std::vector<EventMarker>& out);
};

} // namespace fdr
