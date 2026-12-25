# Offline AI

A native React Native workspace for local GGUF chat and retrieval-augmented generation (RAG). Inspired by [Private Mind](https://github.com/software-mansion-labs/private-mind).

## What runs locally

- Chat generation uses llama.cpp through `llama.rn`.
- Import a separate GGUF embedding model to index TXT, Markdown and CSV files.
- React Native RAG splits documents into overlapping passages. OP-SQLite stores their embeddings and text locally.
- Retrieval combines vector similarity and SQLite FTS5 keyword search. Reciprocal rank fusion and maximal marginal relevance rank the passages. Tap a retrieved passage under an answer to inspect its text.
- Chats, tasks, notes, models and the document index persist on the device across restarts.

The app never calls a hosted inference service. Its only network use is downloading a starter model from huggingface.co after you confirm it. You can avoid that entirely by importing your own GGUF files. Initial development dependency installation requires internet access. An installed release build can run offline once models are installed. Debug builds normally need Metro.

## Development

Requirements are Node 22.11 or newer, npm, and the native toolchain for your platform. For iOS use macOS, Xcode and CocoaPods. For Android use Android Studio, Android SDK 36, Build Tools 36.0.0, NDK 29.0.14206865 and JDK 17.

```sh
npm ci
npm run typecheck
npm test -- --runInBand
npm run lint
```

The postinstall script applies the OP-SQLite iOS compatibility patch used by Private Mind. If install scripts were disabled, run `npx patch-package` before building.

The `llama.rn` install script downloads native libraries from its GitHub release and verifies their checksums. This can take several minutes. If install scripts were disabled, run `node node_modules/llama.rn/install/download-native-artifacts.js` before building.

For iOS

```sh
cd ios
pod install
cd ..
npm run ios
```

For Android, start an emulator or connect a device, then run

```sh
npm run android
```

The Android project builds the generic CPU variant of llama.rn from source. You can also build an APK directly with Gradle:

```sh
cd android
./gradlew :app:assembleDebug -PreactNativeArchitectures=arm64-v8a
cd ..
```

The first native build can take several minutes. The project sets `rnllamaVariants=rnllama` in `android/gradle.properties` to limit compilation to the generic CPU variant. Remove that setting to build the additional optimized variants.

Use `npm start` to start Metro separately if needed. For an offline installation, build a release with the JavaScript bundle embedded using the native release build tooling.

## Model setup

1. Open **Models & documents** and download the starter chat and embedding models, or copy your own chat and embedding GGUF files onto the device. The starters come from [Qwen2.5 1.5B Instruct GGUF](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF) and [Nomic Embed Text v1.5 GGUF](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF). If you bring your own, check the license and choose a quantization that fits device memory.
2. To use your own files, import each one in its corresponding card. Import copies the file into app storage, so allow space for a temporary copy. Each model is test-loaded before it replaces the current one, and interrupted imports are finished or cleaned up at the next launch.
3. Add a UTF-8 TXT, Markdown or CSV file under 2 MB. Repeat to add more documents.
4. Open **Chat** and ask a question about the document. Chat works without an embedding model when the library is empty.

Nomic files whose names contain “nomic” receive the model's query and document prefixes. Other embedding models use plain text. Replacing the embedding model clears the existing index, so import the documents again. The app uses CPU inference for broad device compatibility and opens each model only when needed. Large models may be slow or exceed device memory.

## Project layout

- `App.tsx` contains the chat and library interface.
- `src/local.ts` handles file import and model lifecycle.
- `src/embeddings.ts` adapts the local GGUF embedding model to React Native RAG.
- `src/store.ts` manages document splitting, vector persistence and legacy JSON migration.
- `src/hybrid.ts` and `src/ranking.ts` implement hybrid retrieval and ranking adapted from Private Mind.
- `__tests__/` covers citation formatting and ranking helpers.
- `THIRD_PARTY_NOTICES.md` records attribution for adapted code.
- `ios/` and `android/` contain the native projects.

The previous JSON index is migrated into SQLite on first use with the same embedding model. Replacing that model clears the index. Keyword search falls back to vector search if FTS5 initialization fails.

Private Mind uses ExecuTorch for inference. This app retains its GGUF models and llama.rn runtime. PDF extraction remains outside the current implementation.

# private-llm
