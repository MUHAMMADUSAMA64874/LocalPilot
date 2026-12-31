// Front end vs Python: reads UTF-8 lines "lang<TAB>text" and writes one JSON line per input line:
//   {"symbols": [...], "stress": [...], "langs": [...], "unknown": [...]}  or  {"error": "...", "kind": "nothing|error"}
// Lines whose lang is "@sentences", "@finished" or "@shorter" run that infer helper instead: {"out": [...]}.
//   m22_g2p_dump --in cases.tsv --out cpp.jsonl [--espeak-dll PATH] [--espeak-data DIR]
#include <cstdio>
#include <fstream>
#include <iostream>
#include <memory>
#include <string>
#include <vector>

#include "espeak.h"
#include "m22_frontend.h"

namespace {
std::string json_str(const std::string& s) {
    std::string o = "\"";
    for (unsigned char c : s) {
        if (c == '"') o += "\\\"";
        else if (c == '\\') o += "\\\\";
        else if (c == '\n') o += "\\n";
        else if (c == '\t') o += "\\t";
        else if (c == '\r') o += "\\r";
        else if (c < 0x20) { char b[8]; std::snprintf(b, sizeof b, "\\u%04x", c); o += b; }
        else o += char(c);
    }
    return o + "\"";
}
std::string json_list(const std::vector<std::string>& v) {
    std::string o = "[";
    for (size_t i = 0; i < v.size(); ++i) o += (i ? ", " : "") + json_str(v[i]);
    return o + "]";
}
std::string json_list(const std::vector<int32_t>& v) {
    std::string o = "[";
    for (size_t i = 0; i < v.size(); ++i) o += (i ? ", " : "") + std::to_string(v[i]);
    return o + "]";
}
}  // namespace

int main(int argc, char** argv) {
    std::string in_path, out_path, dll, data;
    for (int i = 1; i < argc; ++i) {
        const std::string a = argv[i];
        auto next = [&]() -> std::string { if (i + 1 >= argc) { std::cerr << "missing value for " << a << "\n"; std::exit(2); } return argv[++i]; };
        if (a == "--in") in_path = next();
        else if (a == "--out") out_path = next();
        else if (a == "--espeak-dll") dll = next();
        else if (a == "--espeak-data") data = next();
        else { std::cerr << "unknown argument " << a << "\n"; return 2; }
    }
    if (in_path.empty() || out_path.empty()) { std::cerr << "usage: m22_g2p_dump --in cases.tsv --out cpp.jsonl\n"; return 2; }
    std::unique_ptr<Espeak> espeak;
    try { espeak = std::make_unique<Espeak>(dll, data); }
    catch (const std::exception& e) { std::cerr << "warning: " << e.what() << " (eSpeak languages will fail)\n"; }
    M22Frontend fe(espeak.get(), M22Frontend::symbols(), M22Frontend::languages());
    std::ifstream in(in_path, std::ios::binary);
    std::ofstream out(out_path, std::ios::binary);
    if (!in || !out) { std::cerr << "cannot open input or output\n"; return 1; }
    std::string line;
    size_t n = 0;
    while (std::getline(in, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        const size_t tab = line.find('\t');
        const std::string lang = tab == std::string::npos ? std::string() : line.substr(0, tab);
        const std::string text = tab == std::string::npos ? line : line.substr(tab + 1);
        try {
            if (lang == "@sentences") out << "{\"out\": " << json_list(m22_sentences(text)) << "}\n";
            else if (lang == "@finished") out << "{\"out\": " << json_list(std::vector<std::string>{m22_finished(text)}) << "}\n";
            else if (lang == "@shorter") out << "{\"out\": " << json_list(m22_shorter(text)) << "}\n";
            else {
                const M22Phonemized p = fe.phonemize(text, lang);
                out << "{\"symbols\": " << json_list(p.symbols) << ", \"stress\": " << json_list(p.stress) << ", \"langs\": "
                    << json_list(p.langs) << ", \"unknown\": " << json_list(p.unknown) << "}\n";
            }
        } catch (const M22NothingToPronounce& e) {
            out << "{\"error\": " << json_str(e.what()) << ", \"kind\": \"nothing\"}\n";
        } catch (const std::exception& e) {
            out << "{\"error\": " << json_str(e.what()) << ", \"kind\": \"error\"}\n";
        }
        ++n;
    }
    std::cerr << n << " lines" << (espeak ? ", eSpeak NG " + espeak->version() : std::string()) << "\n";
    return 0;
}
