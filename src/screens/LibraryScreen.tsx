import React from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { Action } from '../components';
import { starterModels } from '../catalog';
import type { InstalledModel, ModelKind } from '../local';
import { formatBytes } from '../modelErrors';
import type { Passage } from '../rag';
import { useTheme } from '../theme';

function describeInstalled(model: InstalledModel | null) {
  return model
    ? `Installed: ${model.name} · ${formatBytes(model.size)}`
    : 'Not installed';
}

export function LibraryScreen({
  models,
  count,
  busy,
  searchQuery,
  searchResults,
  onImportModel,
  onDownloadModel,
  onRemoveModel,
  documents,
  onAddDocument,
  onOpenDocument,
  onDeleteDocument,
  onSearchQuery,
  onSearch,
  onOpenChat,
}: {
  models: Record<ModelKind, InstalledModel | null>;
  count: number;
  busy: boolean;
  searchQuery: string;
  searchResults: Passage[] | null;
  onImportModel: (kind: ModelKind) => void;
  onDownloadModel: (kind: ModelKind) => void;
  onRemoveModel: (kind: ModelKind) => void;
  documents: { name: string; count: number }[];
  onAddDocument: () => void;
  onOpenDocument: (name: string) => void;
  onDeleteDocument: (name: string) => void;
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
        Download a starter model or import your own GGUF file. Chats and
        documents are processed and stored on this device.
      </Text>
      {(['chat', 'embedding'] as const).map(kind => (
        <View key={kind} style={styles.card}>
          <Text style={styles.cardTitle}>
            {kind === 'chat' ? 'Chat model' : 'Embedding model'}
          </Text>
          <Text style={styles.sub}>
            {kind === 'chat'
              ? 'Generates answers'
              : 'Indexes and searches documents'}
          </Text>
          <Text style={styles.sub}>{describeInstalled(models[kind])}</Text>
          {models[kind]?.name !== starterModels[kind].fileName && (
            <Action
              label={`Download ${starterModels[kind].label}`}
              disabled={busy}
              onPress={() => onDownloadModel(kind)}
            />
          )}
          <View style={styles.cardActions}>
            <Action
              secondary
              label={models[kind] ? 'Replace from file' : 'Import GGUF file'}
              disabled={busy}
              onPress={() => onImportModel(kind)}
            />
            {models[kind] && (
              <Action
                secondary
                label="Remove"
                disabled={busy}
                onPress={() => onRemoveModel(kind)}
              />
            )}
          </View>
        </View>
      ))}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Document library</Text>
        <Text style={styles.sub}>
          {count} indexed {count === 1 ? 'passage' : 'passages'} · TXT,
          Markdown, CSV
        </Text>
        <Action
          secondary
          label="Add document"
          disabled={busy || !models.embedding}
          onPress={onAddDocument}
        />
        {documents.map(({ name, count: passages }) => (
          <View key={name} style={styles.searchResult}>
            <Text style={styles.conversationTitle}>{name}</Text>
            <Text style={styles.sub}>
              {passages} {passages === 1 ? 'passage' : 'passages'}
            </Text>
            <View style={styles.cardActions}>
              <Action
                label="Open"
                secondary
                disabled={busy}
                onPress={() => onOpenDocument(name)}
              />
              <Action
                label="Delete"
                secondary
                disabled={busy}
                onPress={() => onDeleteDocument(name)}
              />
            </View>
          </View>
        ))}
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
