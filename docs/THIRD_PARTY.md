# Third-party parts of LocalPilot

| Part | Used for | Licence | Origin |
|---|---|---|---|
| Qwen3.5 4B, Q4_K_M | Answers | Apache 2.0 | [Qwen](https://huggingface.co/Qwen) |
| llama.cpp b13368, ggml | Running the model | MIT | [ggml-org/llama.cpp](https://github.com/ggml-org/llama.cpp) |
| NVIDIA CUDA 12.4 runtime files (cudart, cublas, cublasLt) | Running the model on an NVIDIA card | NVIDIA CUDA EULA | [NVIDIA](https://docs.nvidia.com/cuda/eula/) |
| LLVM OpenMP | Running the model | Apache 2.0 with LLVM exception | LICENSE-LLVM-OpenMP in the runtime folder |
| whisper.cpp 1.9.6 | Speech to text | MIT | [ggml-org/whisper.cpp](https://github.com/ggml-org/whisper.cpp) |
| Whisper small | Speech to text | MIT | [openai/whisper](https://github.com/openai/whisper) |
| IndicConformer, Urdu and Hindi | Speech to text | MIT | [AI4Bharat](https://github.com/AI4Bharat/IndicConformerASR), [ONNX export](https://huggingface.co/parismitaglobalsolutions/indicconformer-sherpa-onnx) |
| sherpa-onnx 2.0.4 | Running speech models | Apache 2.0 | [k2-fsa/sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) |
| ONNX Runtime | Running speech models | MIT | [microsoft/onnxruntime](https://github.com/microsoft/onnxruntime) |
| Silero VAD | Finding the end of speech | MIT | [snakers4/silero-vad](https://github.com/snakers4/silero-vad) |
| Tiny Voca Indic 30M | Urdu voice | Code Apache 2.0, weights CC BY 4.0, trained on AI4Bharat Rasa (CC BY 4.0) | [RL10x](https://huggingface.co/RL10x/tiny-voca-indic-30m) |
| eSpeak NG 1.52.0 | Pronunciation for the Urdu voice | GPL 3 or later | [espeak-ng](https://github.com/espeak-ng/espeak-ng/tree/1.52.0), built by [espeakng-loader](https://github.com/thewh1teagle/espeakng-loader) |
| Noto Nastaliq Urdu | Urdu text on screen | SIL Open Font License 1.1 | Noto-OFL.txt |
| Microsoft WebView2 loader | App window | Microsoft software licence | [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) |
| Microsoft Visual C++ runtime | Running the programs above | Microsoft software licence | Visual Studio 2022 Build Tools |

## Source for the GPL part

The Urdu voice uses eSpeak NG 1.52.0 without changes. The release contains espeak-ng.dll and its data in UrduVoice.

- Source: <https://github.com/espeak-ng/espeak-ng/tree/1.52.0>
- Build scripts for the DLL: <https://github.com/thewh1teagle/espeakng-loader>
- Source and build script of LocalPilot.Voice.exe, the separate program that loads the DLL: the [voice](../voice) folder of this repository

If one of these links stops working, open an issue and ask for the source.

## Not settled

- The Urdu and Hindi speech models come from a public ONNX export of AI4Bharat models. The model pages show MIT. The export has not been compared with the original weights.
- Nobody with legal training has reviewed this list. Get advice before you sell LocalPilot or publish it widely.
