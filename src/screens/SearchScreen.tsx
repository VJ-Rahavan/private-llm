import React from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Action } from '../components';
import type { SearchHit, SearchKind } from '../search';
import { useTheme } from '../theme';
import type { Topic, TopicItem } from '../topics';

const kindLabels: Record<SearchKind, string> = {
  task: 'Task',
  note: 'Note',
  document: 'Document',
  chat: 'Chat',
};

function countLabel(items: TopicItem[]): string {
  const counts = new Map<string, number>();
  for (const { kind } of items) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  return [...counts]
    .map(([kind, count]) => `${count} ${kind}${count === 1 ? '' : 's'}`)
    .join(' · ');
}

export function SearchScreen({
  query,
  hits,
  topics,
  openTopic,
  busy,
  onQuery,
  onSearch,
  onOpenHit,
  onOpenTopic,
}: {
  query: string;
  hits: SearchHit[] | null;
  topics: Topic[];
  openTopic: string | null;
  busy: boolean;
  onQuery: (query: string) => void;
  onSearch: () => void;
  onOpenHit: (hit: SearchHit) => void;
  onOpenTopic: (name: string | null) => void;
}) {
  const { styles, palette } = useTheme();
  return (
    <ScrollView
      contentContainerStyle={styles.library}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.eyebrow}>TASKS, NOTES, DOCUMENTS, CHATS</Text>
      <Text style={styles.pageTitle}>Search</Text>
      <View style={styles.searchRow}>
        <TextInput
          style={styles.input}
          value={query}
          onChangeText={onQuery}
          placeholder="Search everything…"
          placeholderTextColor={palette.muted}
          returnKeyType="search"
          onSubmitEditing={onSearch}
        />
        <Action
          label="Search"
          onPress={onSearch}
          disabled={busy || !query.trim()}
        />
      </View>
      {hits && !hits.length && (
        <Text style={styles.heroBody}>Nothing matches those words.</Text>
      )}
      {hits?.map(hit => (
        <Pressable
          key={`${hit.kind}:${hit.id}`}
          accessibilityRole="button"
          disabled={busy}
          onPress={() => onOpenHit(hit)}
          style={styles.card}
        >
          <Text style={styles.eyebrow}>
            {kindLabels[hit.kind].toUpperCase()}
          </Text>
          <Text style={styles.conversationTitle}>{hit.title}</Text>
          <Text style={styles.sub}>{hit.snippet}</Text>
        </Pressable>
      ))}
      {!hits && (
        <>
          <Text style={styles.sectionTitle}>Topics</Text>
          {!topics.length && (
            <Text style={styles.heroBody}>
              Words and tags shared by your notes, tasks and documents will link
              them here.
            </Text>
          )}
          {topics.map(topic => (
            <View key={topic.name} style={styles.card}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: openTopic === topic.name }}
                onPress={() =>
                  onOpenTopic(openTopic === topic.name ? null : topic.name)
                }
              >
                <Text style={styles.conversationTitle}>{topic.name}</Text>
                <Text style={styles.sub}>{countLabel(topic.items)}</Text>
              </Pressable>
              {openTopic === topic.name &&
                topic.items.map(item => (
                  <Text key={item.key} style={styles.sub}>
                    {kindLabels[item.kind]}: {item.label}
                  </Text>
                ))}
            </View>
          ))}
        </>
      )}
    </ScrollView>
  );
}
