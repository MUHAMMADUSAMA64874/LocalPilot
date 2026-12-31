// Windows x64. Send one phrase to EOF or a sequence of length-prefixed
// UTF-8 phrases over private, inherited pipes. Stdout is binary audio only.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <functional>
#include <memory>
#include <string>
#include <vector>
#include "espeak.h"
#include "m22_frontend.h"
#include "tts.h"

namespace {
// Exact engine, utterance and RIFF routines extracted from the pinned Tiny Voca
// Indic CLI at build time. No original argument handling, server or file writer.
#include "speech.inc"
constexpr DWORD input_limit = 1000;
constexpr ULONGLONG read_deadline_ms = 5000;

int validate(const char* buffer, DWORD used, std::string& input) {
    if (!used || used > input_limit) return 2;
    if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, buffer, int(used), nullptr, 0)) return 2;
    input.assign(buffer, used);
    if (input.rfind("\xEF\xBB\xBF", 0) == 0) input.erase(0, 3);
    for (unsigned char c : input)
        if (c == 127 || (c < 32 && c != '\n' && c != '\r' && c != '\t')) return 2;
    if (m22_sentences(input).empty()) return 2;
    return 0;
}

int read_input(std::string& input) {
    HANDLE handle = GetStdHandle(STD_INPUT_HANDLE);
    const auto type = GetFileType(handle);
    if (type != FILE_TYPE_PIPE && type != FILE_TYPE_DISK) return 2;
    const ULONGLONG start = GetTickCount64();
    char buffer[input_limit + 1];
    DWORD used = 0;
    while (used <= input_limit) {
        if (GetTickCount64() - start >= read_deadline_ms) return 5;
        DWORD available = input_limit + 1 - used;
        if (type == FILE_TYPE_PIPE) {
            DWORD waiting = 0;
            if (!PeekNamedPipe(handle, nullptr, 0, nullptr, &waiting, nullptr)) {
                if (GetLastError() == ERROR_BROKEN_PIPE) break;
                return 2;
            }
            if (waiting == 0) { Sleep(3); continue; }
            available = std::min(available, waiting);
        }
        DWORD got = 0;
        if (!ReadFile(handle, buffer + used, available, &got, nullptr)) {
            if (GetLastError() == ERROR_BROKEN_PIPE) break;
            return 2;
        }
        if (!got) break;
        used += got;
    }
    return validate(buffer, used, input);
}

// ReadFile sleeps in the kernel between phrases. A host job closes on exit,
// interrupting a blocked write or read. No parent polling or network listener.
int next_phrase(HANDLE pipe, std::string& text) {
    DWORD length = 0, count = 0;
    if (!ReadFile(pipe, &length, sizeof(length), &count, nullptr)) {
        return GetLastError() == ERROR_BROKEN_PIPE ? 0 : 2;
    }
    const ULONGLONG start = GetTickCount64();
    auto finish = [&](void* p, DWORD size, DWORD offset) -> int {
        while (offset < size) {
            if (GetTickCount64() - start >= read_deadline_ms) return 5;
            DWORD available = 0;
            if (!PeekNamedPipe(pipe, nullptr, 0, nullptr, &available, nullptr)) return 2;
            if (!available) { Sleep(2); continue; }
            DWORD n = 0;
            if (!ReadFile(pipe, static_cast<char*>(p) + offset,
                          std::min(size - offset, available), &n, nullptr) || !n) return 2;
            offset += n;
        }
        return 0;
    };
    int result = finish(&length, sizeof(length), count);
    if (result) return result;
    if (!length || length > input_limit) return 2;
    char body[input_limit];
    result = finish(body, length, 0);
    if (result) return result;
    result = validate(body, length, text);
    return result ? result : 1;
}

int render(HANDLE output, Engine& engine, const std::string& input) {
    Job job;
    job.text = input;
    job.voice = "ur_f";
    job.style = "neutral";
    job.seed = 0;
    job.speed = 0.94f;
    const auto samples = speak_text(engine, job, nullptr);
    if (samples.empty() || samples.size() > 750000u ||
        !std::all_of(samples.begin(), samples.end(), [](float v){ return std::isfinite(v); })) return 3;
    const auto bytes = wav_bytes(samples, 24000);
    size_t sent = 0;
    while (sent < bytes.size()) {
        DWORD amount = 0;
        const DWORD chunk = DWORD(std::min<size_t>(bytes.size() - sent, 32768));
        if (!WriteFile(output, bytes.data() + sent, chunk, &amount, nullptr) || !amount) return 4;
        sent += amount;
    }
    return 0;
}

int run(HANDLE output, bool resident) {
    HANDLE pipe = GetStdHandle(STD_INPUT_HANDLE);
    if (resident && (GetFileType(pipe) != FILE_TYPE_PIPE || GetFileType(output) != FILE_TYPE_PIPE)) return 2;
    std::string phrase;
    if (!resident) {
        const int code = read_input(phrase);
        if (code) return code;
    }
    wchar_t path[MAX_PATH] = {};
    const DWORD len = GetModuleFileNameW(nullptr, path, MAX_PATH);
    if (len == 0 || len >= MAX_PATH) return 3;
    const std::wstring location(path, len);
    const size_t slash = location.find_last_of(L"\\/");
    if (slash == std::wstring::npos) return 3;
    const std::wstring dir = location.substr(0, slash);
    if (!SetCurrentDirectoryW(dir.c_str())) return 3;
    if (!SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_APPLICATION_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32)) return 3;
    // Check the adjacent files explicitly. Never fall back to an environment
    // variable, an eSpeak installation elsewhere or a host-supplied DLL path.
    if (GetFileAttributesW(L"espeak-ng.dll") == INVALID_FILE_ATTRIBUTES ||
        GetFileAttributesW(L"espeak-ng-data\\phondata") == INVALID_FILE_ATTRIBUTES ||
        GetFileAttributesW(L"tts_indic_30m_q8_0.gguf") == INVALID_FILE_ATTRIBUTES) return 3;
    const int length = WideCharToMultiByte(CP_UTF8, 0, dir.c_str(), int(dir.size()), nullptr, 0, nullptr, nullptr);
    if (!length) return 3;
    std::string base(length, '\0');
    WideCharToMultiByte(CP_UTF8, 0, dir.c_str(), int(dir.size()), base.data(), length, nullptr, nullptr);
    Espeak espeak(base + "\\espeak-ng.dll", base + "\\espeak-ng-data");
    Engine engine;
    engine.model = TtsModel::load("tts_indic_30m_q8_0.gguf", 4);
    if (!engine.model || !engine.model->multilingual() ||
        engine.model->meta_string("frontend") != "m22" ||
        engine.model->meta_string("frontend_fingerprint") != M22Frontend::fingerprint() ||
        engine.model->sample_rate() != 24000) return 3;
    engine.frontend = std::make_unique<M22Frontend>(&espeak, engine.model->symbols(), engine.model->languages());
    if (!resident) return render(output, engine, phrase);
    for (;;) {
        const int code = next_phrase(pipe, phrase);
        if (code != 1) return code;
        // RIFF bytes 4..7 contain the little-endian response size minus eight.
        const int result = render(output, engine, phrase);
        if (result) return result;
    }
}
} // namespace

int main(int argc, char** argv) {
    SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);
    const bool resident = argc == 2 && std::strcmp(argv[1], "--resident") == 0;
    if (argc != 1 && !resident) return 2;
    HANDLE output = nullptr;
    const HANDLE self = GetCurrentProcess();
    if (!DuplicateHandle(self, GetStdHandle(STD_OUTPUT_HANDLE), self, &output, 0, FALSE, DUPLICATE_SAME_ACCESS)) return 4;
    // Keep diagnostics from all native libraries out of the data stream.
    FILE* sink = nullptr;
    if (freopen_s(&sink, "NUL", "w", stderr) || freopen_s(&sink, "NUL", "w", stdout)) return 4;
    int result = 3;
    try {
        result = run(output, resident);
    } catch (const M22NothingToPronounce&) {
        result = 2;
    } catch (...) {
        result = 3;
    }
    CloseHandle(output);
    return result;
}
