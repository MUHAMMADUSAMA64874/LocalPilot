cmake_minimum_required(VERSION 3.14)
project(tiny_voca_indic C CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if (NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

# Tiny Voca Indic 30M in C++: src/tts.cpp = transformer + per-bin renderer on ggml, src/synth.cpp = STFT synthesis,
# src/m22_frontend.cpp = the multilingual front end (eSpeak NG is loaded at run time, not linked), src/main.cpp = program.

# Faster x86 builds (off by default, so the program also runs on older CPUs):
#   TTS_AVX2      the engine's fused ops use AVX2/FMA (any x86-64 CPU from 2013 on)
#   TTS_AVX_VNNI  int8 dot products for the Q8_0 model (Intel 12th gen / AMD Zen 4 and newer; crashes on older CPUs)
option(TTS_AVX2 "compile the engine with AVX2/FMA" OFF)
option(TTS_AVX_VNNI "turn on ggml's AVX-VNNI kernels" OFF)

# ggml v0.29.0 (the version the engine was written and checked against): static, CPU only
include(FetchContent)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(GGML_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(GGML_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(GGML_NATIVE ON CACHE BOOL "" FORCE)
set(GGML_LLAMAFILE ON CACHE BOOL "" FORCE)            # llamafile's tinyBLAS: the fast f32 matrix multiply on x86
if (TTS_AVX_VNNI)
  set(GGML_AVX_VNNI ON CACHE BOOL "" FORCE)
endif()
FetchContent_Declare(ggml GIT_REPOSITORY https://github.com/ggml-org/ggml.git GIT_TAG v0.29.0 GIT_SHALLOW TRUE)
FetchContent_MakeAvailable(ggml)

add_library(tts_engine STATIC src/tts.cpp src/synth.cpp)
target_include_directories(tts_engine PUBLIC src)
target_link_libraries(tts_engine PUBLIC ggml)
find_package(OpenMP)                                 # synth.cpp: STFT frames and the pulse train on several threads
if (OpenMP_CXX_FOUND)
  target_link_libraries(tts_engine PUBLIC OpenMP::OpenMP_CXX)
endif()

add_library(m22_frontend STATIC src/m22_frontend.cpp src/unicode.cpp src/espeak.cpp)
target_include_directories(m22_frontend PUBLIC src)
if (NOT WIN32)
  target_link_libraries(m22_frontend PUBLIC ${CMAKE_DL_LIBS})
endif()

# tts_m14: command line (--text, --text-file, --batch) and a small web server (--serve) for the page in ../web
add_executable(tts_m14 src/main.cpp)
target_include_directories(tts_m14 PRIVATE third_party)          # cpp-httplib
target_link_libraries(tts_m14 PRIVATE tts_engine m22_frontend)

# m22_g2p_dump: the front end's output (symbols, language ids, nasal flags), for comparing with the Python one
add_executable(m22_g2p_dump tools/g2p_dump.cpp)
target_link_libraries(m22_g2p_dump PRIVATE m22_frontend)

if (WIN32)
  target_compile_definitions(tts_m14 PRIVATE _WIN32_WINNT=0x0A00 NOMINMAX)
  target_link_libraries(tts_m14 PRIVATE ws2_32 psapi shell32)
else()
  find_package(Threads REQUIRED)
  target_link_libraries(tts_m14 PRIVATE Threads::Threads)
endif()

if (MSVC)
  target_compile_options(tts_engine PRIVATE /utf-8 /W3)
  target_compile_options(m22_frontend PRIVATE /utf-8 /W3 /bigobj)
  target_compile_options(m22_g2p_dump PRIVATE /utf-8)
  target_compile_options(tts_m14 PRIVATE /utf-8 /bigobj)
  if (TTS_AVX2)
    target_compile_options(tts_engine PRIVATE /arch:AVX2)
  endif()
elseif (TTS_AVX2)
  target_compile_options(tts_engine PRIVATE -mavx2 -mfma)
endif()
