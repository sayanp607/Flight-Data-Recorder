cmake_minimum_required(VERSION 3.16)
project(flight_data_recorder_core VERSION 1.0.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_library(fdr_core STATIC
    core/src/recorder.cpp
)

target_include_directories(fdr_core PUBLIC
    ${CMAKE_CURRENT_SOURCE_DIR}/core/include
)

if(MSVC)
    target_compile_options(fdr_core PRIVATE /W4)
else()
    target_compile_options(fdr_core PRIVATE -Wall -Wextra -Wpedantic)
endif()

add_executable(fdr_core_tests
    core/tests/recorder_tests.cpp
)
target_link_libraries(fdr_core_tests PRIVATE fdr_core)

enable_testing()
add_test(NAME FlightDataRecorderCoreTests COMMAND fdr_core_tests)
