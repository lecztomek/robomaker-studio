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
