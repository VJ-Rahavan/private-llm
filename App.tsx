import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StatusBar,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  cancelDownload,
  cancelled,
  downloadModel,
  importModel,
  installedModel,
  removeModel,
  type InstalledModel,
  type ModelKind,
  recoverInterruptedImports,
} from './src/local';
import { starterModels } from './src/catalog';
import { describeError, formatBytes } from './src/modelErrors';
import { runAgent } from './src/agent';
import {
  createConversation,
  deleteConversation,
  frequentPrompts,
  initHistory,
  listConversations,
  loadMessages,
  renameConversation,
  saveMessage,
  type Conversation,
  type StoredMessage,
} from './src/history';
import {
  createTask,
  deleteTask,
  initTasks,
  listTasks,
  updateTask,
  type Task,
} from './src/tasks';
import {
  deleteAnnotations,
  initAnnotations,
  listAnnotations,
  saveAnnotation,
  type Annotation,
} from './src/annotations';
import { addDays, toDay } from './src/dates';
import {
  conversationMarkdown,
  documentMarkdown,
  notesMarkdown,
  shareMarkdown,
} from './src/export';
import {
  draftTask,
  needsAttention,
  planDay,
  suggestActions,
  type TaskDraft,
} from './src/planner';
import { searchEverything, type SearchHit } from './src/search';
import { loadTopics, type Topic } from './src/topics';
import {
  initInsights,
  shouldShowBriefing,
  markBriefingShown,
  buildBriefingPrompt,
  dismissSetup,
  setupDismissed,
} from './src/insights';
import {
  deleteNote,
  initNotes,
  listNotes,
  markNoteReviewed,
  saveNote,
  type Note,
} from './src/notes';
import {
  deleteDocument,
  findPassages,
  getDocumentPassages,
  indexDocument,
  libraryCount,
  listDocumentSources,
} from './src/store';
import type { Passage } from './src/rag';
import { Action } from './src/components';
import { ChatScreen, type Setup } from './src/screens/ChatScreen';
import {
  DocumentScreen,
  type OpenDocument,
} from './src/screens/DocumentScreen';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { LibraryScreen } from './src/screens/LibraryScreen';
import { SearchScreen } from './src/screens/SearchScreen';
import { TodayScreen } from './src/screens/TodayScreen';
import { useTheme } from './src/theme';

type Message = StoredMessage;
const NOTES_SHOWN = 200;

const tabLabels = {
  chat: 'Chat',
  today: 'Today',
  search: 'Search',
  history: 'History',
  library: 'Library',
};
type Tab = keyof typeof tabLabels;

function Workspace() {
  const { styles, palette, dark } = useTheme();
  const [tab, setTab] = useState<Tab>('chat');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [models, setModels] = useState<
    Record<ModelKind, InstalledModel | null>
  >({ chat: null, embedding: null });
  const [downloading, setDownloading] = useState(false);
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState('Loading');
  const [notice, setNotice] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [showBriefing, setShowBriefing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Passage[] | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [documents, setDocuments] = useState<{ name: string; count: number }[]>(
    [],
  );
  const [openDocument, setOpenDocument] = useState<OpenDocument | null>(null);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [openTopic, setOpenTopic] = useState<string | null>(null);
  const [everythingQuery, setEverythingQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [frequent, setFrequent] = useState<string[]>([]);
  const [setupSkipped, setSetupSkipped] = useState(true);
  const lock = useRef(true);
  const now = new Date();
  const plan = planDay(tasks, notes, now);
  const attention = needsAttention(plan);

  async function refresh() {
    const [chat, embedding, index, savedTasks, savedNotes, sources, prompts] =
      await Promise.all([
        installedModel('chat'),
        installedModel('embedding'),
        libraryCount(),
        listTasks(),
        listNotes(NOTES_SHOWN),
        listDocumentSources(),
        frequentPrompts(),
      ]);
    setModels({ chat, embedding });
    setCount(index);
    setTasks(savedTasks);
    setNotes(savedNotes);
    setDocuments(sources);
    setFrequent(prompts);
  }

  useEffect(() => {
    async function start() {
      await Promise.all([
        initHistory(),
        initTasks(),
        initNotes(),
        initInsights(),
        initAnnotations(),
      ]);
      const notices = await recoverInterruptedImports();
      if (notices.length) setNotice(notices.join('\n'));
      const saved = await listConversations();
      setConversations(saved);
      if (saved.length) {
        setMessages(await loadMessages(saved[0].id));
        setConversationId(saved[0].id);
      }
      setShowBriefing(await shouldShowBriefing());
      setSetupSkipped(await setupDismissed());
      await refresh();
    }
    start()
      .catch(async e => {
        setNotice(describeError(e));
        await refresh().catch(() => {});
      })
      .finally(() => {
        lock.current = false;
        setBusy('');
      });
  }, []);

  async function run(label: string, task: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(label);
    setNotice('');
    try {
      await task();
    } catch (e) {
      if (!cancelled(e)) setNotice(describeError(e));
    } finally {
      await refresh().catch(e => setNotice(describeError(e)));
      lock.current = false;
      setBusy('');
    }
  }

  function importFile(kind: ModelKind) {
    confirmReplacement(kind, () =>
      run('Importing model', async () => {
        const name = await importModel(kind);
        setNotice(`Imported ${name}.`);
      }),
    );
  }

  function download(kind: ModelKind) {
    const { label, size, license } = starterModels[kind];
    const start = () =>
      run('Starting download', async () => {
        setDownloading(true);
        try {
          await downloadModel(
            kind,
            fraction =>
              setBusy(
                `Downloading ${label}, ${Math.floor(
                  fraction * 100,
                )}% of ${formatBytes(size)}`,
              ),
            () => {
              setDownloading(false);
              setBusy('Checking the model');
            },
          );
          setNotice(`${label} is ready.`);
        } finally {
          setDownloading(false);
        }
      });
    Alert.alert(
      `Download ${label}?`,
      `This downloads ${formatBytes(
        size,
      )} from huggingface.co (${license} licence). Wi-Fi is recommended. Keep the app open until it finishes.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Download',
          onPress: () => confirmReplacement(kind, start),
        },
      ],
    );
  }

  function confirmRemoval(kind: ModelKind) {
    Alert.alert(
      `Remove ${kind} model?`,
      kind === 'chat'
        ? 'You will need another chat model to get answers.'
        : 'Your documents stay in the library, but you will need an embedding model to add or search them.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => run('Removing model', () => removeModel(kind)),
        },
      ],
    );
  }

  function confirmReplacement(kind: ModelKind, start: () => void) {
    if (kind === 'embedding' && count > 0) {
      Alert.alert(
        'Replace embedding model?',
        'Replacing it clears the current document index. Add your documents again afterward.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Replace', onPress: start },
        ],
      );
    } else {
      start();
    }
  }

  function addDocument() {
    run('Indexing document', async () => {
      const n = await indexDocument();
      setNotice(
        `Added ${n} ${n === 1 ? 'passage' : 'passages'} to the library.`,
      );
    });
  }

  function showEmptyChat() {
    setConversationId(null);
    setMessages([]);
  }

  function newChat() {
    if (lock.current) return;
    showEmptyChat();
    setNotice('');
    setTab('chat');
  }

  function openConversation(id: number) {
    run('Opening chat', async () => {
      setMessages(await loadMessages(id));
      setConversationId(id);
      setTab('chat');
    });
  }

  function rename(id: number, title: string) {
    run('Renaming chat', async () => {
      await renameConversation(id, title);
      setConversations(await listConversations());
    });
  }

  function confirmDelete({ id, title }: Conversation) {
    Alert.alert('Delete chat?', `“${title}” will be permanently deleted.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          run('Deleting chat', async () => {
            await deleteConversation(id);
            if (id === conversationId) showEmptyChat();
            setConversations(await listConversations());
          }),
      },
    ]);
  }

  function ask(
    history: Message[],
    title: string,
    label: string,
    onAnswered?: () => Promise<void>,
  ) {
    setMessages([...history, { role: 'assistant', text: '' }]);
    run(label, async () => {
      try {
        const id = conversationId ?? (await createConversation(title));
        setConversationId(id);
        await saveMessage(id, history[history.length - 1]);
        setConversations(await listConversations());
        const result = await runAgent(
          history
            .slice(-6)
            .map(m => ({ role: m.role, content: m.text.slice(0, 1200) })),
          {
            onText: text =>
              setMessages([...history, { role: 'assistant', text }]),
            onStatus: setBusy,
          },
        );
        const answer: Message = {
          role: 'assistant',
          text: result.text,
          sources: result.sources.length ? result.sources : undefined,
          toolUses: result.toolUses.length ? result.toolUses : undefined,
        };
        setMessages([...history, answer]);
        await saveMessage(id, answer);
        await onAnswered?.();
      } catch (error) {
        setMessages(history);
        throw error;
      }
    });
  }

  function triggerBriefing() {
    if (!models.chat || lock.current) return;
    setShowBriefing(false);
    ask(
      [{ role: 'user', text: buildBriefingPrompt() }],
      'Daily briefing',
      'Preparing briefing',
      markBriefingShown,
    );
  }

  function searchLibrary() {
    const q = searchQuery.trim();
    if (!q || !models.embedding || lock.current) return;
    run('Searching', async () => {
      const passages = await findPassages(q);
      setSearchResults(passages);
    });
  }

  function selectTab(next: Tab) {
    setTab(next);
    setNotice('');
    if (next === 'search')
      loadTopics()
        .then(setTopics)
        .catch(e => setNotice(describeError(e)));
  }

  function capture(kind: 'task' | 'note', text: string) {
    run('Saving', async () => {
      if (kind === 'note') {
        await saveNote({ content: text });
      } else {
        await createTask(draftTask(text, plan.today));
      }
    });
  }

  function completeTask(task: Task) {
    run('Saving', async () => {
      const updated = await updateTask(task.id, { status: 'done' });
      if (updated && updated.status !== 'done')
        setNotice(`Done. “${updated.title}” is next due ${updated.dueDate}.`);
    });
  }

  function postponeTask(task: Task) {
    run('Saving', async () => {
      await updateTask(task.id, { dueDate: addDays(toDay(new Date()), 1) });
    });
  }

  function confirmDestructive(
    title: string,
    message: string,
    task: () => Promise<void>,
  ) {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => run('Deleting', task),
      },
    ]);
  }

  function makeTasks(note: Note, drafts: TaskDraft[]) {
    run('Saving', async () => {
      for (const draftedTask of drafts)
        await createTask({
          ...draftedTask,
          details:
            note.content.length > draftedTask.title.length + 20
              ? `From note: ${note.content.slice(0, 300)}`
              : '',
        });
      await markNoteReviewed(note.id);
    });
  }

  function searchAll() {
    if (!everythingQuery.trim()) return;
    run('Searching', async () => {
      setHits(await searchEverything(everythingQuery));
    });
  }

  async function showDocument(name: string) {
    setOpenDocument({
      name,
      passages: await getDocumentPassages(name),
      annotations: await listAnnotations(name),
    });
    setTab('library');
  }

  function openHit({ kind, id, title }: SearchHit) {
    if (kind === 'chat') openConversation(Number(id));
    else if (kind === 'document')
      run('Opening document', () => showDocument(title.replace(/ · \d+$/, '')));
    else setTab('today');
  }

  function annotate(source: string, annotation: Annotation) {
    if (!openDocument) return;
    run('Saving', async () => {
      await saveAnnotation(openDocument.name, source, annotation);
      setOpenDocument({
        ...openDocument,
        annotations: await listAnnotations(openDocument.name),
      });
    });
  }

  function shareConversation({ id, title }: Conversation) {
    run('Preparing chat', async () =>
      shareMarkdown(title, conversationMarkdown(title, await loadMessages(id))),
    );
  }

  const setupSteps = [
    {
      label: 'Download a chat model',
      done: !!models.chat,
      onPress: () => download('chat'),
    },
    {
      label: 'Download a document search model',
      done: !!models.embedding,
      onPress: () => download('embedding'),
    },
    {
      label: 'Add your first document',
      done: count > 0,
      onPress: addDocument,
    },
  ];
  const setup: Setup | null =
    !models.chat || (!setupSkipped && setupSteps.some(step => !step.done))
      ? {
          steps: setupSteps,
          onDismiss: models.chat
            ? () => {
                setSetupSkipped(true);
                dismissSetup().catch(e => setNotice(describeError(e)));
              }
            : undefined,
        }
      : null;

  function send() {
    const question = draft.trim();
    if (!question || !models.chat || lock.current) return;
    setDraft('');
    ask([...messages, { role: 'user', text: question }], question, 'Thinking');
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.header}>
          <View style={styles.brandMark}>
            <Text style={styles.markText}>O</Text>
          </View>
          <View style={styles.flex}>
            <Text style={styles.brand}>Offline AI</Text>
            <Text style={styles.sub} numberOfLines={1}>
              On-device workspace
            </Text>
          </View>
          {!!messages.length && (
            <Pressable
              accessibilityRole="button"
              onPress={newChat}
              disabled={!!busy}
              style={[styles.pill, !!busy && { opacity: 0.5 }]}
            >
              <Text style={styles.pillText}>New chat</Text>
            </Pressable>
          )}
          <View style={styles.pill}>
            <View style={styles.dot} />
            <Text style={styles.pillText}>Local</Text>
          </View>
        </View>
        <View style={styles.tabs}>
          {(Object.keys(tabLabels) as Tab[]).map(t => (
            <Pressable
              key={t}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === t }}
              onPress={() => selectTab(t)}
              style={[styles.tab, tab === t && styles.activeTab]}
            >
              <Text
                style={[styles.tabText, tab === t && { color: palette.ink }]}
              >
                {t === 'today' && attention
                  ? `${tabLabels[t]} ${attention}`
                  : tabLabels[t]}
              </Text>
            </Pressable>
          ))}
        </View>
        {!!notice && (
          <View style={styles.notice}>
            <Text style={styles.noticeText}>{notice}</Text>
          </View>
        )}
        {!!busy && (
          <View style={styles.busy}>
            <ActivityIndicator color={palette.accent} />
            <Text style={[styles.sub, styles.flex]}>{busy}…</Text>
            {downloading && (
              <Action label="Cancel" secondary onPress={cancelDownload} />
            )}
          </View>
        )}
        {tab === 'chat' ? (
          <ChatScreen
            messages={messages}
            draft={draft}
            busy={!!busy}
            chatReady={!!models.chat}
            hasDocuments={count > 0}
            showBriefing={showBriefing}
            onDraft={setDraft}
            onSend={send}
            onBriefing={triggerBriefing}
            setup={setup}
            suggestions={suggestActions(plan, frequent)}
          />
        ) : tab === 'today' ? (
          <TodayScreen
            plan={plan}
            notes={notes}
            busy={!!busy}
            onCapture={capture}
            onComplete={completeTask}
            onPostpone={postponeTask}
            onDeleteTask={task =>
              confirmDestructive(
                'Delete task?',
                `“${task.title}” will be permanently deleted.`,
                () => deleteTask(task.id),
              )
            }
            onMakeTasks={makeTasks}
            onKeepNote={note => run('Saving', () => markNoteReviewed(note.id))}
            onDeleteNote={note =>
              confirmDestructive(
                'Delete note?',
                'This note will be permanently deleted.',
                () => deleteNote(note.id),
              )
            }
            onShareNotes={() =>
              run('Preparing notes', () =>
                shareMarkdown('Notes', notesMarkdown(notes)),
              )
            }
          />
        ) : tab === 'search' ? (
          <SearchScreen
            query={everythingQuery}
            hits={hits}
            topics={topics}
            openTopic={openTopic}
            busy={!!busy}
            onQuery={query => {
              setEverythingQuery(query);
              if (!query.trim()) setHits(null);
            }}
            onSearch={searchAll}
            onOpenHit={openHit}
            onOpenTopic={setOpenTopic}
          />
        ) : tab === 'history' ? (
          <HistoryScreen
            conversations={conversations}
            currentId={conversationId}
            busy={!!busy}
            onOpen={openConversation}
            onRename={rename}
            onDelete={confirmDelete}
            onShare={shareConversation}
          />
        ) : openDocument ? (
          <DocumentScreen
            document={openDocument}
            busy={!!busy}
            onAnnotate={annotate}
            onShare={() =>
              run('Preparing document', () =>
                shareMarkdown(
                  openDocument.name,
                  documentMarkdown(
                    openDocument.name,
                    openDocument.passages,
                    openDocument.annotations,
                  ),
                ),
              )
            }
            onClose={() => setOpenDocument(null)}
          />
        ) : (
          <LibraryScreen
            documents={documents}
            onOpenDocument={name =>
              run('Opening document', () => showDocument(name))
            }
            onDeleteDocument={name =>
              confirmDestructive(
                'Delete document?',
                `“${name}” and its highlights and comments will be removed from the library.`,
                async () => {
                  await deleteDocument(name);
                  await deleteAnnotations(name);
                },
              )
            }
            models={models}
            count={count}
            busy={!!busy}
            searchQuery={searchQuery}
            searchResults={searchResults}
            onImportModel={importFile}
            onDownloadModel={download}
            onRemoveModel={confirmRemoval}
            onAddDocument={addDocument}
            onSearchQuery={query => {
              setSearchQuery(query);
              if (!query.trim()) setSearchResults(null);
            }}
            onSearch={searchLibrary}
            onOpenChat={() => setTab('chat')}
          />
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Workspace />
    </SafeAreaProvider>
  );
}
