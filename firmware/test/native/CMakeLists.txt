# Host-side unit tests for hardware-independent firmware libraries.
#   cmake -S firmware/test/native -B build/native && cmake --build build/native && ctest --test-dir build/native
cmake_minimum_required(VERSION 3.16)
project(robomaker_firmware_native_tests CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

set(LIB_DIR ${CMAKE_CURRENT_LIST_DIR}/../../lib)

add_executable(test_clementoni
  test_clementoni.cpp
  ${LIB_DIR}/clementoni/src/clementoni_protocol.cpp
  ${LIB_DIR}/clementoni/src/motor_controller.cpp)
target_include_directories(test_clementoni PRIVATE ${LIB_DIR}/clementoni/src)
target_compile_options(test_clementoni PRIVATE -Wall -Wextra -Werror)

enable_testing()
add_test(NAME clementoni COMMAND test_clementoni)

add_executable(test_robovm
  test_robovm.cpp
  ${LIB_DIR}/robovm/src/robovm.cpp)
target_include_directories(test_robovm PRIVATE ${LIB_DIR}/robovm/src)
target_compile_options(test_robovm PRIVATE -Wall -Wextra -Werror)
target_compile_definitions(test_robovm PRIVATE
  ROBOVM_VECTORS_DIR="${CMAKE_CURRENT_LIST_DIR}/../../../shared/robovm/vectors")
add_test(NAME robovm COMMAND test_robovm)

# cloudutil: pairing code + base64 (pure) and Firestore JSON (needs ArduinoJson v7,
# header-only, which also runs on the host). Point ARDUINOJSON_DIR at a checkout
# (the directory containing src/ArduinoJson.h) or let CMake find .pio/libdeps.
add_executable(test_cloudutil
  test_cloudutil.cpp
  ${LIB_DIR}/cloudutil/src/pair_code.cpp
  ${LIB_DIR}/cloudutil/src/b64decode.cpp)
target_include_directories(test_cloudutil PRIVATE ${LIB_DIR}/cloudutil/src)
target_compile_options(test_cloudutil PRIVATE -Wall -Wextra -Werror)
add_test(NAME cloudutil COMMAND test_cloudutil)

find_path(ARDUINOJSON_INCLUDE ArduinoJson.h
  HINTS $ENV{ARDUINOJSON_DIR}/src ${ARDUINOJSON_DIR}/src
        ${CMAKE_CURRENT_LIST_DIR}/../../.pio/libdeps/esp32s3zero/ArduinoJson/src)
if(ARDUINOJSON_INCLUDE)
  add_executable(test_firestore_json
    test_firestore_json.cpp
    ${LIB_DIR}/cloudutil/src/firestore_json.cpp
    ${LIB_DIR}/cloudutil/src/b64decode.cpp
    ${LIB_DIR}/robovm/src/robovm.cpp)
  target_include_directories(test_firestore_json PRIVATE
    ${LIB_DIR}/cloudutil/src ${LIB_DIR}/robovm/src ${ARDUINOJSON_INCLUDE})
  target_compile_options(test_firestore_json PRIVATE -Wall -Wextra)
  target_compile_definitions(test_firestore_json PRIVATE
    ROBOVM_VECTORS_DIR="${CMAKE_CURRENT_LIST_DIR}/../../../shared/robovm/vectors")
  add_test(NAME firestore_json COMMAND test_firestore_json)

  add_executable(test_panelcore
    test_panelcore.cpp
    ${LIB_DIR}/panelcore/src/panelcore.cpp)
  target_include_directories(test_panelcore PRIVATE ${LIB_DIR}/panelcore/src ${ARDUINOJSON_INCLUDE})
  target_compile_options(test_panelcore PRIVATE -Wall -Wextra)
  add_test(NAME panelcore COMMAND test_panelcore)
else()
  message(STATUS "ArduinoJson not found (set ARDUINOJSON_DIR): skipping test_firestore_json")
endif()

if(ARDUINOJSON_INCLUDE)
  add_executable(test_diagcore
    test_diagcore.cpp
    ${LIB_DIR}/diagcore/src/diagcore.cpp)
  target_include_directories(test_diagcore PRIVATE ${LIB_DIR}/diagcore/src ${ARDUINOJSON_INCLUDE})
  target_compile_options(test_diagcore PRIVATE -Wall -Wextra)
  add_test(NAME diagcore COMMAND test_diagcore)
endif()
