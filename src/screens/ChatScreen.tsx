import React, { useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import type { ToolUse } from '../agent';
import { Action } from '../components';
import type { StoredMessage } from '../history';
import { buildPlanningPrompt } from '../insights';
import { useTheme } from '../theme';

function Sources({ items }: { items: NonNullable<StoredMessage['sources']> }) {
  const { styles } = useTheme();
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
  const { styles } = useTheme();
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

export type Setup = {
  steps: { label: string; done: boolean; onPress: () => void }[];
  onDismiss?: () => void;
};

function SetupSteps({ steps, onDismiss, busy }: Setup & { busy: boolean }) {
  const { styles } = useTheme();
  const next = steps.find(step => !step.done);
  return (
    <View style={styles.toolSteps}>
      <Text style={styles.conversationTitle}>Set up</Text>
      {steps.map((step, i) => (
        <Text key={step.label} style={styles.sub}>
          {step.done ? '✓' : `${i + 1}.`} {step.label}
        </Text>
      ))}
      {next && (
        <Action label={next.label} disabled={busy} onPress={next.onPress} />
      )}
      {onDismiss && (
        <Action
          label="Skip the rest"
          secondary
          disabled={busy}
          onPress={onDismiss}
        />
      )}
    </View>
  );
}

export function ChatScreen({
  messages,
  draft,
  busy,
  chatReady,
  hasDocuments,
  showBriefing,
  onDraft,
  onSend,
  onBriefing,
  setup,
  suggestions,
}: {
  messages: StoredMessage[];
  draft: string;
  busy: boolean;
  chatReady: boolean;
  hasDocuments: boolean;
  showBriefing: boolean;
  onDraft: (text: string) => void;
  onSend: () => void;
  onBriefing: () => void;
  setup: Setup | null;
  suggestions: string[];
}) {
  const { styles, palette } = useTheme();
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  return (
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
            <Text style={styles.heroTitle}>A private space to think.</Text>
            <Text style={styles.heroBody}>
              Ask a question or bring your own documents into the conversation.
            </Text>
            {setup && <SetupSteps busy={busy} {...setup} />}
            {chatReady && showBriefing && (
              <Action
                label="Get daily briefing"
                onPress={onBriefing}
                disabled={busy}
              />
            )}
            {chatReady && (
              <View style={styles.suggestions}>
                <Pressable
                  onPress={() => onDraft(buildPlanningPrompt())}
                  style={styles.suggestion}
                >
                  <Text style={styles.suggestionText}>Plan my day</Text>
                </Pressable>
                <Pressable
                  onPress={() => onDraft('Show me all my tasks.')}
                  style={styles.suggestion}
                >
                  <Text style={styles.suggestionText}>View tasks</Text>
                </Pressable>
                <Pressable
                  onPress={() => onDraft('Note: ')}
                  style={styles.suggestion}
                >
                  <Text style={styles.suggestionText}>Capture a thought</Text>
                </Pressable>
                {suggestions.map(suggestion => (
                  <Pressable
                    key={suggestion}
                    onPress={() => onDraft(suggestion)}
                    style={styles.suggestion}
                  >
                    <Text style={styles.suggestionText}>{suggestion}</Text>
                  </Pressable>
                ))}
                {hasDocuments && (
                  <Pressable
                    onPress={() =>
                      onDraft('Summarize the key points in my documents.')
                    }
                    style={styles.suggestion}
                  >
                    <Text style={styles.suggestionText}>Summarize docs</Text>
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
              m.role === 'user' ? styles.userBubble : styles.assistantBubble,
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
          onChangeText={onDraft}
          multiline
          placeholder="Ask a question…"
          placeholderTextColor={palette.muted}
          editable={!busy}
          maxLength={1200}
        />
        <Action
          label="Send"
          onPress={onSend}
          disabled={busy || !chatReady || !draft.trim()}
        />
      </View>
    </>
  );
}
