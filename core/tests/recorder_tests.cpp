#include "fdr/recorder.hpp"

#include <cmath>
#include <iostream>
#include <stdexcept>
#include <string>

namespace {

void expectTrue(bool cond, const std::string& msg) {
    if (!cond) {
        throw std::runtime_error("Assertion failed: " + msg);
    }
}

void testMonotonicTimestampsAndPauseResume() {
    fdr::FlightRecorderSession session("FLT-1", "Test Climb");
    session.start();

    auto r1 = session.ingestSample({1000, fdr::FlightPhase::CLIMB, 500.0, 5.0, 220.0, 6.0, 0.0, 42.0, 28.0, 2.0});
    expectTrue(r1.accepted, "First sample accepted");

    auto nonMono = session.ingestSample({900, fdr::FlightPhase::CLIMB, 510.0, 5.0, 221.0, 6.0, 0.0, 42.0, 28.0, 2.0});
    expectTrue(!nonMono.accepted, "Non-monotonic timestamp rejected");

    session.pause();
    auto whilePaused = session.ingestSample({2000, fdr::FlightPhase::CLIMB, 520.0, 5.0, 222.0, 6.0, 0.0, 42.0, 28.0, 2.0});
    expectTrue(!whilePaused.accepted, "Sample rejected while paused");

    session.start();
    auto afterResume = session.ingestSample({2000, fdr::FlightPhase::CLIMB, 530.0, 5.0, 223.0, 6.0, 0.0, 42.0, 28.0, 2.0});
    expectTrue(afterResume.accepted, "Sample accepted after resume");
    expectTrue(session.samples().size() == 2, "Exactly 2 samples recorded");
}

void testMissingDataNotZeroedAndCsvExport() {
    fdr::FlightRecorderSession session("FLT-2", "Dropout Test");
    session.start();

    fdr::FlightSample dropout{
        1000, fdr::FlightPhase::CRUISE, std::nullopt, 0.0, 420.0, 0.5, 0.0, 48.0, 28.0, 2.1
    };
    auto r = session.ingestSample(dropout);
    expectTrue(r.accepted, "Dropout sample accepted");
    expectTrue(!session.samples()[0].altitudeM.has_value(), "Missing altitude stays nullopt, not 0");
    expectTrue(!r.generatedMarkers.empty() && r.generatedMarkers[0].type == "DROPOUT", "DROPOUT marker generated");

    auto summary = session.computeSummary();
    expectTrue(summary.sampleCount == 1, "Summary sampleCount == 1");
    expectTrue(summary.altitudeM.count == 0, "Missing altitude excluded from min/max/avg");

    const std::string csv = session.exportCsv();
    expectTrue(csv.find("1000,CRUISE,,0,420") != std::string::npos, "CSV leaves missing value empty, not 0");
}

void testInterruptedSessionMarkedIncomplete() {
    fdr::FlightRecorderSession session("FLT-3", "Interrupted Flight");
    session.start();
    session.ingestSample({1000, fdr::FlightPhase::DESCENT, 2000.0, -20.0, 350.0, -4.0, 0.0, 50.0, 28.0, 2.0});
    session.markIncomplete();
    expectTrue(session.status() == fdr::SessionStatus::INCOMPLETE, "Interrupted session marked INCOMPLETE");
    expectTrue(session.markers().size() == 1, "Rapid descent marker preserved");
}

} // namespace

int main() {
    testMonotonicTimestampsAndPauseResume();
    testMissingDataNotZeroedAndCsvExport();
    testInterruptedSessionMarkedIncomplete();
    std::cout << "All flight-data-recorder C++17 core tests passed (3/3).\n";
    return 0;
}
