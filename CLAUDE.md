# Offline AI (Private Pilot)

Offline-first React Native AI productivity assistant. All inference runs on-device via llama.rn (GGUF models). No cloud calls at runtime.

## Stack

- React Native 0.89 (New Architecture) + TypeScript 6
- llama.rn 0.13 — GGUF chat and embedding inference with native tool calling
- OP-SQLite — vector store, keyword search (FTS5), chat history
- react-native-rag — document splitting, vector store adapter
- iOS: Xcode + CocoaPods | Android: SDK 36, NDK 29, JDK 17

## Commands

```sh
npm ci                    # install (runs patch-package postinstall)
npm run typecheck         # tsc --noEmit
npm test -- --runInBand   # jest
npm run lint              # eslint
cd ios && pod install     # iOS native deps
npm run ios               # run iOS
npm run android           # run Android
```

## Architecture

```
App.tsx              App state and tab navigation
src/agent.ts         Agent loop — multi-round tool calling via llama.rn
src/routing.ts       Picks lookups to run first and which tools to offer
src/tools.ts         Tool definitions + executors (search, tasks, docs, datetime, calculate)
src/tasks.ts         Task CRUD, repeats and streaks (OP-SQLite)
src/notes.ts         Quick capture notes with tags (OP-SQLite)
src/insights.ts      Daily briefing state and prompt generation
src/history.ts       Saved conversations and messages (OP-SQLite)
src/store.ts         Document splitting, vector store, legacy migration
src/hybrid.ts        Hybrid retrieval — vector + FTS5 + RRF + MMR
src/ranking.ts       Pure scoring: cosine similarity, RRF, term coverage, MMR
src/embeddings.ts    LlamaEmbeddings adapter for GGUF embedding models
src/database.ts      Low-level SQLite helpers
src/local.ts         File picker, verified model import, crash recovery, llama.rn lifecycle
src/dates.ts         Local calendar days, repeats, dates in plain text
src/planner.ts       Day plan, agent agenda, suggestions, note-to-task extraction
src/search.ts        Keyword search across tasks, notes, documents, chats
src/topics.ts        Topics linking notes, tasks and documents
src/annotations.ts   Passage highlights and comments (OP-SQLite)
src/export.ts        Markdown export through the share sheet
src/catalog.ts       Starter models with pinned download URLs and sizes
src/theme.ts         Light and dark palettes, shared styles
src/screens/         One component per tab
src/modelErrors.ts   GGUF header checks and user-facing error messages
src/rag.ts           Passage type and citation formatting
```

## Conventions

- No comments in code. Name things so comments aren't needed. Commit messages carry the reasoning.
- No Co-Authored-By or AI attribution in commits.
- Hermes runtime — no `eval()` or `Function()` with string args.
- Tool definitions use OpenAI-compatible schema format for llama.rn interop.
- Small models pick tools unreliably. `src/routing.ts` runs clear lookups before the model and offers only tools that fit the question; new tools need a group there.
- Agent loop: rounds 1–2 have tools enabled, round 3 forces an answer. Every round streams parsed answer text; text that precedes a tool call is cleared.
- Models are GGUF files that the user imports or downloads from the pinned list in `src/catalog.ts`, never bundled. User-confirmed model downloads are the only network use. Target: Qwen 1.5B–3B Instruct.
