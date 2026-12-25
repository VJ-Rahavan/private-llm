import React from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { Action } from '../components';
import type { ModelKind } from '../local';
import type { Passage } from '../rag';
import { useTheme } from '../theme';

export function LibraryScreen({
  models,
  count,
  busy,
  searchQuery,
  searchResults,
  onLoadModel,
  onAddDocument,
  onSearchQuery,
  onSearch,
  onOpenChat,
}: {
  models: Record<ModelKind, boolean>;
  count: number;
  busy: boolean;
  searchQuery: string;
  searchResults: Passage[] | null;
  onLoadModel: (kind: ModelKind) => void;
  onAddDocument: () => void;
  onSearchQuery: (query: string) => void;
  onSearch: () => void;
  onOpenChat: () => void;
}) {
  const { styles, palette } = useTheme();
  return (
    <ScrollView contentContainerStyle={styles.library}>
      <Text style={styles.eyebrow}>DEVICE STORAGE</Text>
      <Text style={styles.pageTitle}>Models & documents</Text>
      <Text style={styles.heroBody}>
        Import GGUF files from your device. Models and document passages are
        stored in the app’s local files.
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
            disabled={busy}
            onPress={() => onLoadModel(kind)}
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
          disabled={busy || !models.embedding}
          onPress={onAddDocument}
        />
      </View>
      {count > 0 && models.embedding && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Knowledge search</Text>
          <View style={styles.searchRow}>
            <TextInput
              style={styles.searchInput}
              value={searchQuery}
              onChangeText={onSearchQuery}
              placeholder="Search your documents…"
              placeholderTextColor={palette.muted}
              editable={!busy}
              returnKeyType="search"
              onSubmitEditing={onSearch}
            />
            <Action
              label="Search"
              secondary
              onPress={onSearch}
              disabled={busy || !searchQuery.trim()}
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
                  <Text selectable style={styles.source} numberOfLines={4}>
                    {p.text}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>
      )}
      <Action label="Open chat" secondary onPress={onOpenChat} />
    </ScrollView>
  );
}
