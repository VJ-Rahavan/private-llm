# Private Pilot — Todo Plan

## P0: Core Foundation (In Progress)

- [x] Chat with on-device GGUF models via llama.rn
- [x] Document import, splitting, and vector store (OP-SQLite)
- [x] Hybrid retrieval — vector + FTS5 + RRF + MMR
- [x] Agent loop with multi-round tool calling
- [x] Task management — create, list, update via agent tools
- [x] Quick capture notes with tags
- [x] Persistent chat history
- [x] Daily insights and briefing prompts
- [x] Conversation management — multiple threads, rename, delete
- [x] Streaming token output for answers in every agent round
- [ ] Model download progress and management UI
- [x] Error recovery — handle model OOM, corrupted GGUF, interrupted imports

## P1: Productivity Intelligence

- [ ] Smart inbox — surface unfinished tasks, stale notes, overdue items
- [ ] Reminder intelligence — time-aware task nudges from agent context
- [ ] Knowledge graph — link notes, tasks, and documents by topic
- [ ] Calendar-aware context — day/week view feeding into agent prompts
- [ ] Recurring tasks and habits tracking
- [ ] Note-to-task extraction — parse action items from captured notes
- [ ] Document annotations — highlight and comment on imported files
- [ ] Search across everything — unified search over notes, tasks, docs, chat

## P2: Interaction & Polish

- [ ] Voice capture — speech-to-text for quick note and task entry
- [ ] Personal recommendations — suggest actions based on usage patterns
- [ ] Widget support — iOS and Android home screen widgets for quick capture
- [ ] Share sheet integration — capture from other apps into notes/documents
- [ ] Dark mode and theming
- [ ] Onboarding flow — guided model download and first document import
- [ ] Export — markdown, PDF, or plain text export for notes and documents
- [ ] Biometric lock — Face ID / fingerprint to protect private data

## P3: Advanced

- [ ] Multi-model support — different models for chat vs embedding
- [ ] Agent plugins — user-defined tools beyond the built-in set
- [ ] Cross-device sync — encrypted local sync without cloud dependency
- [ ] Prompt templates — reusable prompts for common workflows
- [ ] Batch processing — summarize or tag multiple documents at once
