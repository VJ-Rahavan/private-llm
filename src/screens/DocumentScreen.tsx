import React, { useState } from 'react';
import { FlatList, Text, TextInput, View } from 'react-native';
import type { Annotation } from '../annotations';
import { Action } from '../components';
import type { Passage } from '../rag';
import { useTheme } from '../theme';

export type OpenDocument = {
  name: string;
  passages: Passage[];
  annotations: Map<string, Annotation>;
};

const unmarked: Annotation = { highlighted: false, comment: '' };

function PassageCard({
  passage,
  annotation,
  busy,
  onAnnotate,
}: {
  passage: Passage;
  annotation: Annotation;
  busy: boolean;
  onAnnotate: (annotation: Annotation) => void;
}) {
  const { styles, palette } = useTheme();
  const [comment, setComment] = useState<string | null>(null);
  return (
    <View style={[styles.card, annotation.highlighted && styles.highlighted]}>
      <Text selectable style={styles.message}>
        {passage.text}
      </Text>
      {comment === null && !!annotation.comment && (
        <Text style={styles.sourceLink}>{annotation.comment}</Text>
      )}
      {comment !== null && (
        <TextInput
          style={styles.renameInput}
          accessibilityLabel="Comment"
          autoFocus
          multiline
          value={comment}
          onChangeText={setComment}
          placeholder="Add a comment"
          placeholderTextColor={palette.muted}
          maxLength={1200}
        />
      )}
      <View style={styles.cardActions}>
        {comment === null ? (
          <>
            <Action
              label={annotation.highlighted ? 'Remove highlight' : 'Highlight'}
              secondary
              disabled={busy}
              onPress={() =>
                onAnnotate({
                  ...annotation,
                  highlighted: !annotation.highlighted,
                })
              }
            />
            <Action
              label={annotation.comment ? 'Edit comment' : 'Comment'}
              secondary
              disabled={busy}
              onPress={() => setComment(annotation.comment)}
            />
          </>
        ) : (
          <>
            <Action
              label="Save"
              disabled={busy}
              onPress={() => {
                onAnnotate({ ...annotation, comment: comment.trim() });
                setComment(null);
              }}
            />
            <Action label="Cancel" secondary onPress={() => setComment(null)} />
          </>
        )}
      </View>
    </View>
  );
}

export function DocumentScreen({
  document,
  busy,
  onAnnotate,
  onShare,
  onClose,
}: {
  document: OpenDocument;
  busy: boolean;
  onAnnotate: (source: string, annotation: Annotation) => void;
  onShare: () => void;
  onClose: () => void;
}) {
  const { styles } = useTheme();
  return (
    <FlatList
      data={document.passages}
      keyExtractor={passage => passage.id}
      contentContainerStyle={styles.library}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <View style={styles.documentHeader}>
          <Text style={styles.pageTitle}>{document.name}</Text>
          <View style={styles.cardActions}>
            <Action label="Back to library" secondary onPress={onClose} />
            <Action label="Share" secondary disabled={busy} onPress={onShare} />
          </View>
        </View>
      }
      renderItem={({ item }) => (
        <PassageCard
          passage={item}
          annotation={document.annotations.get(item.source) ?? unmarked}
          busy={busy}
          onAnnotate={annotation => onAnnotate(item.source, annotation)}
        />
      )}
    />
  );
}
