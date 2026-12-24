import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import RNFS from 'react-native-fs';
import {
  cancelled,
  importModel,
  ModelKind,
  paths,
  recoverInterruptedImports,
} from './src/local';
import { describeError } from './src/modelErrors';
import { runAgent, type ToolUse } from './src/agent';
import {
  initHistory,
  loadMessages,
  saveMessage,
  clearHistory,
} from './src/history';
import { initTasks } from './src/tasks';
import {
  initInsights,
  shouldShowBriefing,
  markBriefingShown,
  buildBriefingPrompt,
  buildPlanningPrompt,
} from './src/insights';
import { initNotes } from './src/notes';
import { indexDocument, libraryCount, findPassages } from './src/store';
import type { Passage } from './src/rag';

type Message = {
  role: 'user' | 'assistant';
  text: string;
  sources?: { source: string; text: string }[];
  toolUses?: ToolUse[];
};
const ink = '#172D2A';
const muted = '#526860';
const accent = '#176B54';
const paper = '#F5F4EC';

function Sources({ items }: { items: NonNullable<Message['sources']> }) {
  const [expanded, setExpanded] = useState<number | null>(null);
  return (
    <View style={styles.sources}>
      <Text style={styles.source}>Retrieved passages</Text>
      {items.map((item, i) => (
        <View key={i}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setExpanded(expanded === i ? null : i)}
          >
            <Text style={styles.sourceLink}>
              [{i + 1}] {item.source} {expanded === i ? '−' : '+'}
            </Text>
          </Pressable>
          {expanded === i && (
            <Text selectable style={styles.source}>
              {item.text}
            </Text>
          )}
        </View>
      ))}
    </View>
  );
}

function ToolSteps({ items }: { items: ToolUse[] }) {
  const [expanded, setExpanded] = useState<number | null>(null);
  return (
    <View style={styles.toolSteps}>
      <Text style={styles.toolStepsLabel}>Tools used</Text>
      {items.map((item, i) => (
        <View key={i}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setExpanded(expanded === i ? null : i)}
          >
            <Text style={styles.toolStepLink}>
              {item.name.replace(/_/g, ' ')} {expanded === i ? '−' : '+'}
            </Text>
          </Pressable>
          {expanded === i && (
            <Text selectable style={styles.source}>
              {item.result}
            </Text>
          )}
        </View>
      ))}
    </View>
  );
}

function Action({
  label,
  onPress,
  disabled,
  secondary = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        secondary && styles.secondary,
        (pressed || disabled) && { opacity: 0.6 },
      ]}
    >
      <Text style={[styles.actionText, secondary && { color: accent }]}>
        {label}
      </Text>
    </Pressable>
  );
}

function Workspace() {
  const [tab, setTab] = useState<'chat' | 'library'>('chat');
  const [models, setModels] = useState({ chat: false, embedding: false });
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [showBriefing, setShowBriefing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Passage[] | null>(null);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const lock = useRef(true);

  async function refresh() {
    const [chat, embedding, index] = await Promise.all([
      RNFS.exists(paths.chat),
      RNFS.exists(paths.embedding),
      libraryCount(),
    ]);
    setModels({ chat, embedding });
    setCount(index);
  }
  useEffect(() => {
    const recovered = recoverInterruptedImports()
      .then(async notices => {
        if (notices.length) setNotice(notices.join('\n'));
        await refresh();
      })
      .finally(() => {
        lock.current = false;
      });
    Promise.all([
      recovered,
      initHistory().then(() => loadMessages()),
      initTasks(),
      initInsights().then(() => shouldShowBriefing()),
      initNotes(),
    ])
      .then(([_, msgs, __, briefingDue]) => {
        if (msgs.length) setMessages(msgs);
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

  function load(kind: ModelKind) {
    const start = () =>
      run('Importing model', async () => {
        const name = await importModel(kind);
        setNotice(`Imported ${name}.`);
      });
    if (kind === 'embedding' && models.embedding && count > 0) {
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

  function newChat() {
    if (lock.current) return;
    setMessages([]);
    setNotice('');
    clearHistory().catch(() => {});
  }

  function triggerBriefing() {
    if (!models.chat || lock.current) return;
    setShowBriefing(false);
    const prompt = buildBriefingPrompt();
    const history: Message[] = [{ role: 'user', text: prompt }];
    setMessages([...history, { role: 'assistant', text: '' }]);
    run('Preparing briefing', async () => {
      try {
        await saveMessage({ role: 'user', content: prompt });
        let output = '';
        const result = await runAgent(
          [{ role: 'user', content: prompt }],
          {
            onToken: token => {
              output += token;
              setMessages([...history, { role: 'assistant', text: output }]);
            },
            onStatus: label => setBusy(label),
          },
        );
        const assistantMsg: Message = {
          role: 'assistant',
          text: result.text,
          sources: result.sources.length ? result.sources : undefined,
          toolUses: result.toolUses.length ? result.toolUses : undefined,
        };
        setMessages([...history, assistantMsg]);
        await saveMessage({
          role: 'assistant',
          content: result.text,
          sources: assistantMsg.sources,
          toolUses: assistantMsg.toolUses,
        });
        await markBriefingShown();
      } catch (error) {
        setMessages([]);
        throw error;
      }
    });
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
    const history = [...messages, { role: 'user' as const, text: question }];
    setMessages([...history, { role: 'assistant', text: '' }]);
    setDraft('');
    run('Thinking', async () => {
      try {
        await saveMessage({ role: 'user', content: question });
        let output = '';
        const result = await runAgent(
          history
            .slice(-6)
            .map(m => ({ role: m.role, content: m.text.slice(0, 1200) })),
          {
            onToken: token => {
              output += token;
              setMessages([
                ...history,
                { role: 'assistant', text: output },
              ]);
            },
            onStatus: label => setBusy(label),
          },
        );
        const assistantMsg: Message = {
          role: 'assistant',
          text: result.text,
          sources: result.sources.length ? result.sources : undefined,
          toolUses: result.toolUses.length ? result.toolUses : undefined,
        };
        setMessages([...history, assistantMsg]);
        await saveMessage({
          role: 'assistant',
          content: result.text,
          sources: assistantMsg.sources,
          toolUses: assistantMsg.toolUses,
        });
      } catch (error) {
        setMessages(history);
        throw error;
      }
    });
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" />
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
          {(['chat', 'library'] as const).map(t => (
            <Pressable
              key={t}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === t }}
              onPress={() => {
                setTab(t);
                setNotice('');
              }}
              style={[styles.tab, tab === t && styles.activeTab]}
            >
              <Text style={[styles.tabText, tab === t && { color: ink }]}>
                {t === 'chat' ? 'Chat' : 'Models & documents'}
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
            <ActivityIndicator color={accent} />
            <Text style={styles.sub}>{busy}…</Text>
          </View>
        )}
        {tab === 'chat' ? (
          <>
            <ScrollView
              ref={scroll}
              style={styles.flex}
              contentContainerStyle={styles.chatContent}
              onContentSizeChange={() =>
                scroll.current?.scrollToEnd({ animated: true })
              }
              keyboardShouldPersistTaps="handled"
            >
              {!messages.length && (
                <View style={styles.hero}>
                  <Text style={styles.eyebrow}>YOUR LOCAL ASSISTANT</Text>
                  <Text style={styles.heroTitle}>
                    A private space to think.
                  </Text>
                  <Text style={styles.heroBody}>
                    Ask a question or bring your own documents into the
                    conversation.
                  </Text>
                  {!models.chat && (
                    <Action
                      label="Set up models"
                      onPress={() => setTab('library')}
                    />
                  )}
                  {models.chat && showBriefing && (
                    <Action
                      label="Get daily briefing"
                      onPress={triggerBriefing}
                      disabled={!!busy}
                    />
                  )}
                  {models.chat && (
                    <View style={styles.suggestions}>
                      <Pressable
                        onPress={() => setDraft(buildPlanningPrompt())}
                        style={styles.suggestion}
                      >
                        <Text style={styles.suggestionText}>Plan my day</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => setDraft('Show me all my tasks.')}
                        style={styles.suggestion}
                      >
                        <Text style={styles.suggestionText}>View tasks</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => setDraft('Note: ')}
                        style={styles.suggestion}
                      >
                        <Text style={styles.suggestionText}>Capture a thought</Text>
                      </Pressable>
                      {count > 0 && (
                        <Pressable
                          onPress={() =>
                            setDraft(
                              'Summarize the key points in my documents.',
                            )
                          }
                          style={styles.suggestion}
                        >
                          <Text style={styles.suggestionText}>
                            Summarize docs
                          </Text>
                        </Pressable>
                      )}
                    </View>
                  )}
                </View>
              )}
              {messages.map((m, i) => (
                <View
                  key={i}
                  style={[
                    styles.bubble,
                    m.role === 'user'
                      ? styles.userBubble
                      : styles.assistantBubble,
                  ]}
                >
                  <Text style={styles.eyebrow}>
                    {m.role === 'user' ? 'YOU' : 'ASSISTANT'}
                  </Text>
                  <Text selectable style={styles.message}>
                    {m.text || '…'}
                  </Text>
                  {!!m.toolUses?.length && <ToolSteps items={m.toolUses} />}
                  {!!m.sources?.length && <Sources items={m.sources} />}
                </View>
              ))}
            </ScrollView>
            <View style={styles.composer}>
              <TextInput
                style={styles.input}
                value={draft}
                onChangeText={setDraft}
                multiline
                placeholder="Ask a question…"
                placeholderTextColor={muted}
                editable={!busy}
                maxLength={1200}
              />
              <Action
                label="Send"
                onPress={send}
                disabled={!!busy || !models.chat || !draft.trim()}
              />
            </View>
          </>
        ) : (
          <ScrollView contentContainerStyle={styles.library}>
            <Text style={styles.eyebrow}>DEVICE STORAGE</Text>
            <Text style={styles.pageTitle}>Models & documents</Text>
            <Text style={styles.heroBody}>
              Import GGUF files from your device. Models and document passages
              are stored in the app’s local files.
            </Text>
            {(['chat', 'embedding'] as const).map(kind => (
              <View key={kind} style={styles.card}>
                <Text style={styles.cardTitle}>
                  {kind === 'chat' ? 'Chat model' : 'Embedding model'}
                </Text>
                <Text style={styles.sub}>
                  {models[kind] ? 'Installed' : 'Not installed'} ·{' '}
                  {kind === 'chat'
                    ? 'Generates answers'
                    : 'Indexes and searches documents'}
                </Text>
                <Action
                  secondary
                  label={models[kind] ? 'Replace GGUF' : 'Import GGUF'}
                  disabled={!!busy}
                  onPress={() => load(kind)}
                />
              </View>
            ))}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Document library</Text>
              <Text style={styles.sub}>
                {count} indexed passages · TXT, Markdown, CSV
              </Text>
              <Action
                secondary
                label="Add document"
                disabled={!!busy || !models.embedding}
                onPress={addDocument}
              />
            </View>
            {count > 0 && models.embedding && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Knowledge search</Text>
                <View style={styles.searchRow}>
                  <TextInput
                    style={styles.searchInput}
                    value={searchQuery}
                    onChangeText={q => {
                      setSearchQuery(q);
                      if (!q.trim()) setSearchResults(null);
                    }}
                    placeholder="Search your documents…"
                    placeholderTextColor={muted}
                    editable={!busy}
                    returnKeyType="search"
                    onSubmitEditing={searchLibrary}
                  />
                  <Action
                    label="Search"
                    secondary
                    onPress={searchLibrary}
                    disabled={!!busy || !searchQuery.trim()}
                  />
                </View>
                {searchResults !== null && (
                  <View style={styles.searchResults}>
                    {!searchResults.length && (
                      <Text style={styles.sub}>No matching passages.</Text>
                    )}
                    {searchResults.map((p, i) => (
                      <View key={i} style={styles.searchResult}>
                        <Text style={styles.sourceLink}>
                          [{i + 1}] {p.source}
                        </Text>
                        <Text
                          selectable
                          style={styles.source}
                          numberOfLines={4}
                        >
                          {p.text}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}
            <Action
              label="Open chat"
              secondary
              onPress={() => setTab('chat')}
            />
          </ScrollView>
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

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: paper },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 22,
    paddingVertical: 16,
  },
  brandMark: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markText: { fontSize: 27, fontWeight: '700', color: '#D0F18C' },
  brand: { fontSize: 23, fontWeight: '700', color: ink, letterSpacing: -0.8 },
  sub: { fontSize: 14, color: muted, lineHeight: 20 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 20,
    backgroundColor: '#E1EAD8',
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: accent },
  pillText: { color: accent, fontSize: 13, fontWeight: '600' },
  tabs: {
    flexDirection: 'row',
    marginHorizontal: 22,
    padding: 4,
    borderRadius: 16,
    backgroundColor: '#E6E8DC',
  },
  tab: { flex: 1, paddingVertical: 11, alignItems: 'center', borderRadius: 12 },
  activeTab: { backgroundColor: '#FFFFFF' },
  tabText: { fontSize: 14, fontWeight: '600', color: muted },
  chatContent: { flexGrow: 1, padding: 22, gap: 14 },
  hero: {
    marginTop: 28,
    padding: 24,
    borderRadius: 24,
    backgroundColor: '#E4EBD8',
    gap: 14,
  },
  eyebrow: {
    color: accent,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  heroTitle: {
    color: ink,
    fontSize: 36,
    lineHeight: 41,
    letterSpacing: -1.8,
    fontWeight: '700',
  },
  heroBody: { color: muted, fontSize: 16, lineHeight: 24 },
  suggestions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  suggestion: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  suggestionText: { color: accent, fontSize: 14, fontWeight: '600' },
  action: {
    backgroundColor: accent,
    borderRadius: 13,
    paddingHorizontal: 17,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondary: { backgroundColor: '#E4EBD8' },
  actionText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  bubble: { padding: 16, borderRadius: 19, gap: 7 },
  userBubble: { backgroundColor: '#E4EBD8', marginLeft: 28 },
  assistantBubble: { backgroundColor: '#FFFFFF', marginRight: 12 },
  message: { color: ink, fontSize: 16, lineHeight: 24 },
  sources: { gap: 6 },
  sourceLink: { fontSize: 13, color: accent, fontWeight: '600' },
  source: { fontSize: 12, color: muted, lineHeight: 18 },
  toolSteps: { gap: 6 },
  toolStepsLabel: { fontSize: 11, color: muted, fontWeight: '700', letterSpacing: 1 },
  toolStepLink: { fontSize: 13, color: muted, fontWeight: '600' },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    padding: 16,
    borderTopWidth: 1,
    borderColor: '#D8DED0',
  },
  input: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    color: ink,
    borderRadius: 15,
    paddingHorizontal: 15,
    paddingVertical: 12,
    maxHeight: 120,
    fontSize: 16,
  },
  library: { padding: 22, gap: 14 },
  pageTitle: { fontSize: 30, fontWeight: '700', color: ink, letterSpacing: -1 },
  card: { backgroundColor: '#FFFFFF', padding: 18, borderRadius: 20, gap: 10 },
  cardTitle: { fontSize: 20, fontWeight: '700', color: ink },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: {
    flex: 1,
    backgroundColor: paper,
    color: ink,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
  },
  searchResults: { gap: 10, marginTop: 4 },
  searchResult: { gap: 4 },
  notice: {
    marginHorizontal: 22,
    marginTop: 10,
    backgroundColor: '#E4EBD8',
    padding: 12,
    borderRadius: 12,
  },
  noticeText: { color: ink, fontSize: 14 },
  busy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 22,
    paddingTop: 12,
  },
});
