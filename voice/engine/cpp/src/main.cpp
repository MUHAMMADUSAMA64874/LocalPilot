// tts_m14: multilingual tiny-voca (14 Indian languages, female voices, 8 styles) in C++, no Python.
//
//   tts_m14 --model tts_indic_30m_q8_0.gguf --voice ta_f --style happy --text "வணக்கம், எப்படி இருக்கிறீர்கள்?" --out hello.wav
//   tts_m14 --model tts_indic_30m_q8_0.gguf --batch jobs.tsv          (lines: voice<TAB>style<TAB>out.wav<TAB>text)
//   tts_m14 --model tts_indic_30m_q8_0.gguf --full tts_indic_30m_f32.gguf --serve 8091 [--page web]   (http://127.0.0.1:8091)
//   tts_m14 --model tts_indic_30m_q8_0.gguf --list
//
// The text must already be normalized: numbers, dates, money and times written as words (Python does that in
// infer.speak_text with indic_text/normalize_indic.py; this program does not; the page normalizes Hindi with
// hindi_norm.js). English words may stay in Latin script: the front end reads them with eSpeak NG's English voice.
// eSpeak NG (GPL-3) is loaded at run time: espeak-ng.dll + espeak-ng-data next to this program, or --espeak-dll /
// --espeak-data. It must be the build the model was trained with (eSpeak NG 1.52.0 from espeakng-loader 0.2.4).
// Reading follows tiny_voca.infer.speak_text: sentences, a full stop added when missing, too-long pieces cut after
// commas or halved, one seed per utterance (seed + utterance index), peak limited to 0.99.
#include "httplib.h"     // first: it brings winsock2.h before windows.h

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <functional>
#include <iostream>
#include <map>
#include <memory>
#include <mutex>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

#ifdef _WIN32
#include <windows.h>
#include <psapi.h>
#include <shellapi.h>
#endif

#include "espeak.h"
#include "m22_frontend.h"
#include "tts.h"

namespace {
const float PEAK = 0.99f;

struct Engine {
    std::string name, path;                 // "q8_0" / "f32"
    std::unique_ptr<TtsModel> model;
    std::unique_ptr<M22Frontend> frontend;
};

struct Job {
    std::string voice, lang, style, text, out;
    float speed = 1.0f;
    uint64_t seed = 0;
};

int index_of(const std::vector<std::string>& v, const std::string& x) {
    const auto it = std::find(v.begin(), v.end(), x);
    return it == v.end() ? -1 : int(it - v.begin());
}

std::string lang_of(const Job& job) { return job.lang.empty() ? job.voice.substr(0, job.voice.find('_')) : job.lang; }

// tiny_voca.infer.speak_text (text already normalized)
std::vector<float> speak_text(Engine& e, const Job& job, std::vector<std::string>* unknown, int* utterances = nullptr) {
    const int voice = index_of(e.model->voices(), job.voice);
    if (voice < 0) throw std::runtime_error("unknown voice \"" + job.voice + "\" (--list shows them)");
    const int style = index_of(e.model->styles(), job.style);
    if (style < 0) throw std::runtime_error("unknown style \"" + job.style + "\" (--list shows them)");
    const std::string lang = lang_of(job);
    if (!M22Frontend::has_language(lang)) throw std::runtime_error("unknown language \"" + lang + "\"");
    const int limit = e.model->max_tokens() - 12;
    std::vector<std::vector<float>> waves;
    std::function<void(const std::string&)> read = [&](const std::string& piece) {
        M22Phonemized p;
        try { p = e.frontend->phonemize(piece, lang); } catch (const M22NothingToPronounce&) { return; }
        if (unknown) unknown->insert(unknown->end(), p.unknown.begin(), p.unknown.end());
        if (int(p.ids.size()) <= limit) {
            try {
                TtsOptions o;
                o.style = style; o.voice = voice; o.langs = p.langs.data(); o.speed = job.speed; o.seed = job.seed + waves.size();
                waves.push_back(e.model->synthesize(p.ids, p.stress, o));
                return;
            } catch (const UtteranceTooLong&) {}
        }
        const std::vector<std::string> parts = m22_shorter(piece);
        if (parts.empty()) throw std::runtime_error("one word is too long to speak: " + piece.substr(0, 60));
        for (const auto& part : parts) read(part);
    };
    for (const auto& sentence : m22_sentences(m22_finished(job.text))) read(sentence);
    if (waves.empty()) throw M22NothingToPronounce("nothing in the text could be read");
    if (utterances) *utterances = int(waves.size());
    std::vector<float> wave;
    for (auto& w : waves) wave.insert(wave.end(), w.begin(), w.end());
    float loudest = 0;
    for (float v : wave) loudest = std::max(loudest, std::fabs(v));
    if (loudest > PEAK) for (float& v : wave) v *= PEAK / loudest;
    return wave;
}

std::string wav_bytes(const std::vector<float>& wave, int sr) {
    std::string out;
    auto u32 = [&](uint32_t v) { out.append(reinterpret_cast<const char*>(&v), 4); };
    auto u16 = [&](uint16_t v) { out.append(reinterpret_cast<const char*>(&v), 2); };
    const uint32_t data = uint32_t(wave.size() * 2);
    out += "RIFF"; u32(36 + data); out += "WAVEfmt "; u32(16); u16(1); u16(1); u32(sr); u32(sr * 2); u16(2); u16(16);
    out += "data"; u32(data);
    for (float v : wave) {
        const float c = std::max(-1.0f, std::min(1.0f, v));
        u16(uint16_t(int16_t(std::lround(c * 32767.0f))));
    }
    return out;
}

#ifdef _WIN32
std::wstring wide(const std::string& s) {
    const int len = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, nullptr, 0);
    std::wstring w(len, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, w.data(), len);
    return w;
}
#endif

bool write_file(const std::string& path, const std::string& bytes) {
#ifdef _WIN32
    std::ofstream f(wide(path).c_str(), std::ios::binary);
#else
    std::ofstream f(path, std::ios::binary);
#endif
    f << bytes;
    return bool(f);
}

std::string read_file(const std::string& path, bool must = true) {
#ifdef _WIN32
    std::ifstream f(wide(path).c_str(), std::ios::binary);
#else
    std::ifstream f(path, std::ios::binary);
#endif
    if (!f) { if (must) throw std::runtime_error("cannot read " + path); return {}; }
    std::ostringstream ss; ss << f.rdbuf();
    std::string s = ss.str();
    if (s.rfind("\xEF\xBB\xBF", 0) == 0) s.erase(0, 3);
    return s;
}

double ram_mb() {
#ifdef _WIN32
    PROCESS_MEMORY_COUNTERS pmc{};
    if (GetProcessMemoryInfo(GetCurrentProcess(), &pmc, sizeof(pmc))) return pmc.WorkingSetSize / 1048576.0;
#endif
    return 0;
}

std::string hex(const std::string& s) {
    static const char* d = "0123456789abcdef";
    std::string o;
    for (unsigned char c : s) { o += d[c >> 4]; o += d[c & 15]; }
    return o;
}

// minimal JSON helpers for the /speak request: {"text": "...", "voice": "ta_f", "style": "happy", "speed": 1.0, "model": "q8_0"}
std::string json_string(const std::string& body, const std::string& key) {
    const std::string k = "\"" + key + "\"";
    size_t p = body.find(k);
    if (p == std::string::npos) return {};
    p = body.find(':', p + k.size());
    if (p == std::string::npos) return {};
    p = body.find('"', p);
    if (p == std::string::npos) return {};
    std::string out;
    for (size_t i = p + 1; i < body.size(); ++i) {
        const char c = body[i];
        if (c == '"') return out;
        if (c != '\\') { out += c; continue; }
        if (++i >= body.size()) break;
        const char e = body[i];
        switch (e) {
            case 'n': out += '\n'; break; case 't': out += '\t'; break; case 'r': out += '\r'; break;
            case 'b': case 'f': out += ' '; break;
            case 'u': {
                if (i + 4 >= body.size()) return out;
                uint32_t cp = std::stoul(body.substr(i + 1, 4), nullptr, 16); i += 4;
                if (cp >= 0xD800 && cp <= 0xDBFF && i + 6 < body.size() && body[i + 1] == '\\' && body[i + 2] == 'u') {
                    const uint32_t lo = std::stoul(body.substr(i + 3, 4), nullptr, 16);
                    cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00); i += 6;
                }
                if (cp < 0x80) out += char(cp);
                else if (cp < 0x800) { out += char(0xC0 | (cp >> 6)); out += char(0x80 | (cp & 0x3F)); }
                else if (cp < 0x10000) { out += char(0xE0 | (cp >> 12)); out += char(0x80 | ((cp >> 6) & 0x3F)); out += char(0x80 | (cp & 0x3F)); }
                else { out += char(0xF0 | (cp >> 18)); out += char(0x80 | ((cp >> 12) & 0x3F)); out += char(0x80 | ((cp >> 6) & 0x3F)); out += char(0x80 | (cp & 0x3F)); }
                break;
            }
            default: out += e;
        }
    }
    return out;
}
double json_number(const std::string& body, const std::string& key, double fallback) {
    const std::string k = "\"" + key + "\"";
    size_t p = body.find(k);
    if (p == std::string::npos) return fallback;
    p = body.find(':', p + k.size());
    if (p == std::string::npos) return fallback;
    try { return std::stod(body.substr(p + 1)); } catch (...) { return fallback; }
}
std::string json_escape(const std::string& s) {
    std::string o;
    for (unsigned char c : s) {
        if (c == '"' || c == '\\') { o += '\\'; o += char(c); }
        else if (c == '\n') o += "\\n";
        else if (c < 0x20) o += ' ';
        else o += char(c);
    }
    return o;
}
std::string json_list(const std::vector<std::string>& v) {
    std::string o = "[";
    for (size_t i = 0; i < v.size(); ++i) o += (i ? ",\"" : "\"") + json_escape(v[i]) + "\"";
    return o + "]";
}

std::vector<std::string> utf8_args(int argc, char** argv) {
    std::vector<std::string> out;
#ifdef _WIN32
    // argv is in the ANSI code page (Indic text would become "?"): take the UTF-16 command line instead
    (void)argc; (void)argv;
    int n = 0;
    LPWSTR* w = CommandLineToArgvW(GetCommandLineW(), &n);
    for (int i = 0; i < n; ++i) {
        const int len = WideCharToMultiByte(CP_UTF8, 0, w[i], -1, nullptr, 0, nullptr, nullptr);
        std::string s(size_t(std::max(len - 1, 0)), '\0');
        WideCharToMultiByte(CP_UTF8, 0, w[i], -1, s.data(), len, nullptr, nullptr);
        out.push_back(s);
    }
    LocalFree(w);
#else
    for (int i = 0; i < argc; ++i) out.emplace_back(argv[i]);
#endif
    return out;
}

// 3/4 of the logical processors: on hybrid laptop CPUs (P + E cores) that was fastest (i5-13450HX, 16 -> 12)
int default_threads() {
    const unsigned hw = std::thread::hardware_concurrency();
    return hw == 0 ? 4 : std::max(1, int(hw >= 8 ? hw * 3 / 4 : hw));
}

std::string exe_dir() {
#ifdef _WIN32
    wchar_t buf[MAX_PATH];
    const DWORD n = GetModuleFileNameW(nullptr, buf, MAX_PATH);
    std::wstring w(buf, n);
    w = w.substr(0, w.find_last_of(L"\\/"));
    const int len = WideCharToMultiByte(CP_UTF8, 0, w.c_str(), int(w.size()), nullptr, 0, nullptr, nullptr);
    std::string s(len, '\0');
    WideCharToMultiByte(CP_UTF8, 0, w.c_str(), int(w.size()), s.data(), len, nullptr, nullptr);
    return s;
#else
    return ".";
#endif
}

const char* USAGE =
    "usage: tts_m14 --model M.gguf (--text TEXT | --text-file F) [--voice hi_f] [--lang hi] [--style neutral]\n"
    "               [--out out.wav] [--speed 1.0] [--seed 0] [--threads N] [--phonemes]\n"
    "       tts_m14 --model M.gguf --batch jobs.tsv     (voice<TAB>style<TAB>out.wav<TAB>text per line)\n"
    "       tts_m14 --model M.gguf [--full M_f32.gguf] --serve PORT [--page DIR]\n"
    "       tts_m14 --model M.gguf --list\n"
    "       common: [--espeak-dll PATH] [--espeak-data DIR]\n"
    "The text must be normalized (numbers etc. as words).\n";
}  // namespace

int main(int argc, char** argv) {
#ifdef _WIN32
    SetConsoleOutputCP(CP_UTF8);
#endif
    const std::vector<std::string> args = utf8_args(argc, argv);
    std::map<std::string, std::string> a;
    for (size_t i = 1; i < args.size(); ++i) {
        const std::string& k = args[i];
        if (k.rfind("--", 0) != 0) { std::cerr << "unexpected argument " << k << "\n" << USAGE; return 2; }
        a[k.substr(2)] = (i + 1 < args.size() && args[i + 1].rfind("--", 0) != 0) ? args[++i] : "1";
    }
    auto opt = [&](const char* k, const std::string& d) { const auto it = a.find(k); return it == a.end() ? d : it->second; };
    if (!a.count("model")) { std::cerr << USAGE; return 2; }

    const int threads = std::stoi(opt("threads", std::to_string(default_threads())));
    std::unique_ptr<Espeak> espeak;
    std::vector<std::unique_ptr<Engine>> engines;            // [0] = --model, [1] = --full (optional)
    try {
        try {
            espeak = std::make_unique<Espeak>(opt("espeak-dll", ""), opt("espeak-data", ""));
        } catch (const std::exception& ex) {
            std::cerr << "warning: " << ex.what() << "\n  languages read by eSpeak NG (and English words) will fail\n";
        }
        auto load = [&](const std::string& path) {
            auto e = std::make_unique<Engine>();
            e->path = path;
            e->model = TtsModel::load(path, threads);
            if (!e->model->multilingual() || e->model->meta_string("frontend") != "m22")
                throw std::runtime_error(path + " is not a multilingual m22 model (the Hindi models use tinyvoca/tts_cpp)");
            if (e->model->meta_string("frontend_fingerprint") != M22Frontend::fingerprint())
                throw std::runtime_error(path + " was made for another front end (fingerprint " + e->model->meta_string("frontend_fingerprint") +
                                         ", this program " + M22Frontend::fingerprint() + ")");
            e->frontend = std::make_unique<M22Frontend>(espeak.get(), e->model->symbols(), e->model->languages());
            e->name = e->model->quantized() ? "q8_0" : "f32";
            engines.push_back(std::move(e));
        };
        load(a["model"]);
        if (a.count("full")) load(a["full"]);
        if (engines.size() == 2 && engines[0]->name == engines[1]->name) engines[1]->name += "_2";
    } catch (const std::exception& ex) { std::cerr << "load failed: " << ex.what() << "\n"; return 1; }
    Engine& main_engine = *engines[0];
    const int sr = main_engine.model->sample_rate();

    if (a.count("list")) {
        std::cout << "voices:";
        for (const auto& v : main_engine.model->voices()) std::cout << " " << v;
        std::cout << "\nstyles:";
        for (const auto& s : main_engine.model->styles()) std::cout << " " << s;
        std::cout << "\nlanguages (--lang, default = the voice's):";
        for (const auto& l : main_engine.model->languages()) std::cout << " " << l;
        std::cout << "\nweights: " << main_engine.model->weight_bytes() / 1e6 << " MB (" << main_engine.name << "), threads "
                  << threads << ", eSpeak NG " << (espeak ? espeak->version() : std::string("not loaded")) << "\n";
        return 0;
    }

    if (a.count("serve")) {
        const int port = std::stoi(a["serve"]);
        std::string page_dir = opt("page", "");
        if (page_dir.empty()) {                              // the repository's web/ (cpp/build/../../web), else ./web
            const std::string here = exe_dir();
            page_dir = !read_file(here + "/../../web/index.html", false).empty() ? here + "/../../web" : "web";
        }
        std::mutex lock;
        httplib::Server server;
        server.Get("/", [&](const httplib::Request&, httplib::Response& res) {
            const std::string html = read_file(page_dir + "/index.html", false);
            if (html.empty()) { res.status = 404; res.set_content("page not found: " + page_dir + "/index.html", "text/plain"); return; }
            res.set_content(html, "text/html; charset=utf-8");
        });
        server.Get("/hindi_norm.js", [&](const httplib::Request&, httplib::Response& res) {
            std::string js = read_file(page_dir + "/hindi_norm.js", false);
            if (js.empty()) { res.status = 404; return; }
            res.set_content(js, "application/javascript; charset=utf-8");
        });
        server.Get("/info", [&](const httplib::Request&, httplib::Response& res) {
            std::string models, sizes;
            for (const auto& e : engines) {
                models += (models.empty() ? "\"" : ",\"") + e->name + "\"";
                char b[96]; std::snprintf(b, sizeof b, "\"%s\":%.1f", e->name.c_str(), e->model->weight_bytes() / 1e6);
                sizes += (sizes.empty() ? "" : ",") + std::string(b);
            }
            char tail[160];
            std::snprintf(tail, sizeof tail, ",\"engine\":\"cpp\",\"threads\":%d,\"ram_mb\":%.1f,\"espeak\":\"%s\"}", threads, ram_mb(),
                          espeak ? json_escape(espeak->version()).c_str() : "");
            res.set_content("{\"voices\":" + json_list(main_engine.model->voices()) + ",\"styles\":" + json_list(main_engine.model->styles()) +
                            ",\"languages\":" + json_list(main_engine.model->languages()) + ",\"models\":[" + models + "],\"sizes_mb\":{" +
                            sizes + "}" + tail, "application/json");
        });
        server.Post("/speak", [&](const httplib::Request& req, httplib::Response& res) {
            auto fail = [&](int code, const std::string& msg) {
                res.status = code; res.set_content("{\"detail\":\"" + json_escape(msg) + "\"}", "application/json");
            };
            Job job;
            job.text = json_string(req.body, "text");
            if (job.text.find_first_not_of(" \t\r\n") == std::string::npos) return fail(400, "empty text");
            if (job.text.size() > 20000) return fail(400, "text too long (20,000 bytes at most)");
            job.voice = json_string(req.body, "voice"); if (job.voice.empty()) job.voice = "hi_f";
            job.style = json_string(req.body, "style"); if (job.style.empty()) job.style = "neutral";
            job.lang = json_string(req.body, "lang");
            job.speed = float(std::min(2.0, std::max(0.5, json_number(req.body, "speed", 1.0))));
            job.seed = uint64_t(std::max(0.0, json_number(req.body, "seed", 0.0)));
            const std::string want = json_string(req.body, "model");
            Engine* e = &main_engine;
            for (auto& x : engines) if (x->name == want) e = x.get();
            try {
                std::lock_guard<std::mutex> g(lock);
                std::vector<std::string> unknown;
                int utterances = 0;
                const auto t0 = std::chrono::steady_clock::now();
                const auto wave = speak_text(*e, job, &unknown, &utterances);
                const double took = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
                char a1[32], a2[32];
                std::snprintf(a1, sizeof a1, "%.2f", double(wave.size()) / sr);
                std::snprintf(a2, sizeof a2, "%.3f", took);
                std::string u;
                for (const auto& s : unknown) u += (u.empty() ? "" : " ") + s;
                res.set_header("X-Audio-Seconds", a1);
                res.set_header("X-Compute-Seconds", a2);
                res.set_header("X-Model", e->name);
                res.set_header("X-Utterances", std::to_string(utterances));
                res.set_header("X-Not-Read", hex(u));
                res.set_content(wav_bytes(wave, sr), "audio/wav");
                std::fprintf(stderr, "  /speak %s %s %s: %s s audio in %s s\n", e->name.c_str(), job.voice.c_str(), job.style.c_str(), a1, a2);
            } catch (const std::exception& ex) {
                fail(400, ex.what());
            }
        });
        std::fprintf(stderr, "Multilingual TTS (C++/ggml): http://127.0.0.1:%d\n", port);
        for (const auto& e : engines)
            std::fprintf(stderr, "  model %-5s %s (%.1f MB of weights)\n", e->name.c_str(), e->path.c_str(), e->model->weight_bytes() / 1e6);
        std::fprintf(stderr, "  page %s, %d threads, eSpeak NG %s, RAM %.1f MB\n", page_dir.c_str(), threads,
                     espeak ? espeak->version().c_str() : "NOT LOADED", ram_mb());
        if (!server.listen("127.0.0.1", port)) { std::cerr << "cannot listen on port " << port << "\n"; return 1; }
        return 0;
    }

    std::vector<Job> jobs;
    try {
        if (a.count("batch")) {
            std::istringstream in(read_file(a["batch"]));
            std::string line;
            while (std::getline(in, line)) {
                if (!line.empty() && line.back() == '\r') line.pop_back();
                if (line.empty() || line[0] == '#') continue;
                std::vector<std::string> f;
                size_t p = 0;
                for (int k = 0; k < 3; ++k) {
                    const size_t t = line.find('\t', p);
                    if (t == std::string::npos) throw std::runtime_error("batch line needs voice<TAB>style<TAB>out<TAB>text: " + line.substr(0, 60));
                    f.push_back(line.substr(p, t - p)); p = t + 1;
                }
                Job j; j.voice = f[0]; j.style = f[1]; j.out = f[2]; j.text = line.substr(p);
                j.lang = opt("lang", ""); j.speed = std::stof(opt("speed", "1")); j.seed = std::stoull(opt("seed", "0"));
                jobs.push_back(j);
            }
        } else {
            Job j;
            j.text = a.count("text-file") ? read_file(a["text-file"]) : opt("text", "");
            if (j.text.find_first_not_of(" \t\r\n") == std::string::npos) { std::cerr << "give --text, --text-file, --batch or --serve\n" << USAGE; return 2; }
            j.voice = opt("voice", "hi_f"); j.lang = opt("lang", ""); j.style = opt("style", "neutral"); j.out = opt("out", "out.wav");
            j.speed = std::stof(opt("speed", "1")); j.seed = std::stoull(opt("seed", "0"));
            if (j.speed < 0.5f || j.speed > 2.0f) throw std::runtime_error("--speed must be between 0.5 and 2");
            jobs.push_back(j);
        }
    } catch (const std::exception& ex) { std::cerr << "error: " << ex.what() << "\n"; return 2; }

    int failed = 0;
    for (const Job& j : jobs) {
        try {
            if (a.count("phonemes")) {
                for (const auto& s : m22_sentences(m22_finished(j.text))) {
                    const M22Phonemized p = main_engine.frontend->phonemize(s, lang_of(j));
                    for (size_t k = 0; k < p.symbols.size(); ++k)
                        std::cout << (k ? " " : "") << p.symbols[k] << (p.stress[k] ? "\xCC\x83" : "") << "/" << main_engine.model->languages()[p.langs[k]];
                    std::cout << "\n";
                }
            }
            std::vector<std::string> unknown;
            const auto t0 = std::chrono::steady_clock::now();
            const auto wave = speak_text(main_engine, j, &unknown);
            const double secs = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
            if (!write_file(j.out, wav_bytes(wave, sr))) throw std::runtime_error("cannot write " + j.out);
            std::fprintf(stderr, "%s: %.2f s of audio in %.3f s (%.0fx real time)\n", j.out.c_str(), double(wave.size()) / sr, secs,
                         double(wave.size()) / sr / secs);
            if (!unknown.empty()) {
                std::string u;
                for (const auto& s : unknown) u += " " + s;
                std::fprintf(stderr, "  not read:%s\n", u.c_str());
            }
        } catch (const std::exception& ex) {
            std::fprintf(stderr, "%s: error: %s\n", j.out.c_str(), ex.what());
            ++failed;
        }
    }
    return failed ? 1 : 0;
}
