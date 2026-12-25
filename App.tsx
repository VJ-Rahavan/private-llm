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
  initHistory,
  listConversations,
  loadMessages,
  renameConversation,
  saveMessage,
  type Conversation,
  type StoredMessage,
} from './src/history';
import { initTasks } from './src/tasks';
import {
  initInsights,
  shouldShowBriefing,
  markBriefingShown,
  buildBriefingPrompt,
} from './src/insights';
import { initNotes } from './src/notes';
import { indexDocument, libraryCount, findPassages } from './src/store';
import type { Passage } from './src/rag';
import { Action } from './src/components';
import { ChatScreen } from './src/screens/ChatScreen';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { LibraryScreen } from './src/screens/LibraryScreen';
import { useTheme } from './src/theme';

type Message = StoredMessage;

const tabLabels = {
  chat: 'Chat',
  history: 'History',
  library: 'Models & documents',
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
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [showBriefing, setShowBriefing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Passage[] | null>(null);
  const lock = useRef(true);

  async function refresh() {
    const [chat, embedding, index] = await Promise.all([
      installedModel('chat'),
      installedModel('embedding'),
      libraryCount(),
    ]);
    setModels({ chat, embedding });
    setCount(index);
  }
  useEffect(() => {
    const recovered = recoverInterruptedImports().then(async notices => {
      if (notices.length) setNotice(notices.join('\n'));
      await refresh();
    });
    const history = initHistory().then(async () => {
      const saved = await listConversations();
      setConversations(saved);
      if (!saved.length) return;
      setMessages(await loadMessages(saved[0].id));
      setConversationId(saved[0].id);
    });
    Promise.allSettled([recovered, history]).then(() => {
      lock.current = false;
    });
    Promise.all([
      recovered,
      history,
      initTasks(),
      initInsights().then(() => shouldShowBriefing()),
      initNotes(),
    ])
      .then(([, , , briefingDue]) => {
        if (briefingDue) setShowBriefing(true);
      })
      .catch(e => setNotice(describeError(e)));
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
      setNotice(`Added ${n} passages to the library.`);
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
            <Text style={styles.sub}>On-device workspace</Text>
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
              onPress={() => {
                setTab(t);
                setNotice('');
              }}
              style={[
                styles.tab,
                t === 'library' && styles.wideTab,
                tab === t && styles.activeTab,
              ]}
            >
              <Text
                style={[styles.tabText, tab === t && { color: palette.ink }]}
              >
                {tabLabels[t]}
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
            onSetUp={() => setTab('library')}
          />
        ) : tab === 'history' ? (
          <HistoryScreen
            conversations={conversations}
            currentId={conversationId}
            busy={!!busy}
            onOpen={openConversation}
            onRename={rename}
            onDelete={confirmDelete}
          />
        ) : (
          <LibraryScreen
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
