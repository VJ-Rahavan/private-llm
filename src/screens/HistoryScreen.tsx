import React, { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Action } from '../components';
import type { Conversation } from '../history';
import { useTheme } from '../theme';

function ConversationCard({
  conversation,
  current,
  disabled,
  onOpen,
  onRename,
  onDelete,
  onShare,
}: {
  conversation: Conversation;
  current: boolean;
  disabled: boolean;
  onOpen: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
  onShare: () => void;
}) {
  const { styles } = useTheme();
  const [title, setTitle] = useState<string | null>(null);
  if (title !== null) {
    const save = () => {
      if (disabled || !title.trim()) return;
      onRename(title);
      setTitle(null);
    };
    return (
      <View style={styles.card}>
        <TextInput
          accessibilityLabel="Chat name"
          autoFocus
          style={styles.renameInput}
          value={title}
          onChangeText={setTitle}
          maxLength={48}
          returnKeyType="done"
          onSubmitEditing={save}
        />
        <View style={styles.cardActions}>
          <Action
            label="Save"
            onPress={save}
            disabled={disabled || !title.trim()}
          />
          <Action label="Cancel" secondary onPress={() => setTitle(null)} />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${conversation.title}`}
        disabled={disabled}
        onPress={onOpen}
      >
        <Text style={styles.conversationTitle}>{conversation.title}</Text>
        <Text style={styles.sub}>
          {current ? 'Open now · ' : ''}
          {new Date(conversation.updatedAt).toLocaleDateString()}
        </Text>
      </Pressable>
      <View style={styles.cardActions}>
        <Action
          label="Rename"
          secondary
          disabled={disabled}
          onPress={() => setTitle(conversation.title)}
        />
        <Action label="Share" secondary disabled={disabled} onPress={onShare} />
        <Action
          label="Delete"
          secondary
          disabled={disabled}
          onPress={onDelete}
        />
      </View>
    </View>
  );
}

export function HistoryScreen({
  conversations,
  currentId,
  busy,
  onOpen,
  onRename,
  onDelete,
  onShare,
}: {
  conversations: Conversation[];
  currentId: number | null;
  busy: boolean;
  onOpen: (id: number) => void;
  onRename: (id: number, title: string) => void;
  onDelete: (conversation: Conversation) => void;
  onShare: (conversation: Conversation) => void;
}) {
  const { styles } = useTheme();
  return (
    <ScrollView
      contentContainerStyle={styles.library}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.eyebrow}>SAVED ON THIS DEVICE</Text>
      <Text style={styles.pageTitle}>History</Text>
      {!conversations.length && (
        <Text style={styles.heroBody}>
          Your chats will appear here after you send a message.
        </Text>
      )}
      {conversations.map(conversation => (
        <ConversationCard
          key={conversation.id}
          conversation={conversation}
          current={conversation.id === currentId}
          disabled={busy}
          onOpen={() => onOpen(conversation.id)}
          onRename={title => onRename(conversation.id, title)}
          onDelete={() => onDelete(conversation)}
          onShare={() => onShare(conversation)}
        />
      ))}
    </ScrollView>
  );
}
