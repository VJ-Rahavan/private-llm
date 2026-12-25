# Private Pilot — Todo Plan

## P0: Core Foundation (Done)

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
- [x] Model download progress and management UI
- [x] Error recovery — handle model OOM, corrupted GGUF, interrupted imports

## P1: Productivity Intelligence (Done)

- [x] Smart inbox — surface unfinished tasks, stale notes, overdue items
- [x] Reminder intelligence — time-aware task nudges from agent context
- [x] Knowledge graph — link notes, tasks, and documents by topic
- [x] Calendar-aware context — day/week view feeding into agent prompts
- [x] Recurring tasks and habits tracking
- [x] Note-to-task extraction — parse action items from captured notes
- [x] Document annotations — highlight and comment on imported files
- [x] Search across everything — unified search over notes, tasks, docs, chat

## P2: Interaction & Polish

- [ ] Voice capture — speech-to-text for quick note and task entry
- [x] Personal recommendations — suggest actions based on usage patterns
- [ ] Widget support — iOS and Android home screen widgets for quick capture
- [ ] Share sheet integration — capture from other apps into notes/documents
- [x] Dark mode and theming
- [x] Onboarding flow — guided model download and first document import
- [x] Export — share chats, notes and documents as Markdown
- [ ] Export — PDF
- [ ] Biometric lock — Face ID / fingerprint to protect private data
- [ ] System notifications for due tasks

## P3: Advanced

- [ ] Multi-model support — different models for chat vs embedding
- [ ] Agent plugins — user-defined tools beyond the built-in set
- [ ] Cross-device sync — encrypted local sync without cloud dependency
- [ ] Prompt templates — reusable prompts for common workflows
- [ ] Batch processing — summarize or tag multiple documents at once
