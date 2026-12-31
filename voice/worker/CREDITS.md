# LocalPilot Urdu voice credits

The speech engine runs separately as LocalPilot.Voice.exe. It has one fixed Urdu voice, ur_f, at speed 0.94 with neutral style. The LocalPilot wrapper reads one UTF-8 request from stdin and writes a 24 kHz PCM WAV response to stdout. It has no HTTP endpoint, microphone, account or service.

## Model and speech code

- [Tiny Voca Indic 30M by RL10x](https://huggingface.co/RL10x/tiny-voca-indic-30m/tree/87dac47b8a2c3a3f51cdea0c3fbbd5e7a737a311), including the unmodified Q8_0 weights trained on [AI4Bharat Rasa](https://huggingface.co/datasets/ai4bharat/Rasa). Weights and dataset are credited under [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). This package does not imply endorsement by the creators.
- Tiny Voca Indic engine code under Apache License 2.0, including its source-filter synthesis, multilingual frontend, sentence handling and PCM writer. LocalPilot omits the original server, command line, batch processing and file output, adding bounded in-memory pipes. See [Apache license](licenses/TinyVoca-LICENSE.txt) and [original notice and acknowledgements](licenses/TinyVoca-NOTICE.txt), including the upstream tiny-voca work by Muhammed Nazeem and the Marathi rule attribution to Epitran.
- [ggml v0.29.0](https://github.com/ggml-org/ggml/tree/v0.29.0), static CPU build, [MIT license](licenses/ggml-LICENSE.txt).

## Speech library and data

[eSpeak NG 1.52.0](https://github.com/espeak-ng/espeak-ng/tree/1.52.0) supplies the dynamically loaded espeak-ng.dll and espeak-ng-data via [espeakng-loader 0.2.4](https://pypi.org/project/espeakng-loader/0.2.4/). See the [GPL v3 license text](licenses/eSpeak-GPL-3.0.txt). The Python loader is not bundled. The upstream project and version links identify provenance only. Sources: see docs/THIRD_PARTY.md in the LocalPilot repository.
