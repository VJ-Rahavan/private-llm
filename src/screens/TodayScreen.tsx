import React, { useState } from 'react';
import { Keyboard, ScrollView, Text, TextInput, View } from 'react-native';
import { Action } from '../components';
import { addDays, describeDay } from '../dates';
import type { Note } from '../notes';
import {
  describeDue,
  extractTasks,
  type DayPlan,
  type TaskDraft,
} from '../planner';
import type { Task } from '../tasks';
import { useTheme } from '../theme';

type TaskActions = {
  busy: boolean;
  onComplete: (task: Task) => void;
  onPostpone: (task: Task) => void;
  onDeleteTask: (task: Task) => void;
};

function TaskCard({
  task,
  today,
  overdue = false,
  busy,
  onComplete,
  onPostpone,
  onDeleteTask,
}: TaskActions & { task: Task; today: string; overdue?: boolean }) {
  const { styles, palette } = useTheme();
  return (
    <View style={styles.card}>
      <Text style={styles.conversationTitle}>{task.title}</Text>
      {!!task.details && <Text style={styles.sub}>{task.details}</Text>}
      <Text style={[styles.sub, overdue && { color: palette.warning }]}>
        {describeDue(task, today)}
      </Text>
      <View style={styles.cardActions}>
        <Action label="Done" disabled={busy} onPress={() => onComplete(task)} />
        {task.dueDate !== addDays(today, 1) && (
          <Action
            label="Tomorrow"
            secondary
            disabled={busy}
            onPress={() => onPostpone(task)}
          />
        )}
        <Action
          label="Delete"
          secondary
          disabled={busy}
          onPress={() => onDeleteTask(task)}
        />
      </View>
    </View>
  );
}

function TaskSection({
  title,
  tasks,
  today,
  overdue,
  ...actions
}: TaskActions & {
  title: string;
  tasks: Task[];
  today: string;
  overdue?: boolean;
}) {
  const { styles } = useTheme();
  if (!tasks.length) return null;
  return (
    <>
      <Text style={styles.sectionTitle}>{title}</Text>
      {tasks.map(task => (
        <TaskCard
          key={task.id}
          task={task}
          today={today}
          overdue={overdue}
          {...actions}
        />
      ))}
    </>
  );
}

function NoteCard({
  note,
  today,
  review,
  busy,
  onMakeTasks,
  onKeep,
  onDelete,
}: {
  note: Note;
  today: string;
  review: boolean;
  busy: boolean;
  onMakeTasks: (note: Note, drafts: TaskDraft[]) => void;
  onKeep: (note: Note) => void;
  onDelete: (note: Note) => void;
}) {
  const { styles } = useTheme();
  const drafts = review ? extractTasks(note.content, today) : [];
  return (
    <View style={styles.card}>
      <Text selectable style={styles.message}>
        {note.content}
      </Text>
      <Text style={styles.sub}>
        {[new Date(note.createdAt).toLocaleDateString(), ...note.tags].join(
          ' · ',
        )}
      </Text>
      <View style={styles.cardActions}>
        {!!drafts.length && (
          <Action
            label={
              drafts.length === 1 ? 'Make task' : `Make ${drafts.length} tasks`
            }
            disabled={busy}
            onPress={() => onMakeTasks(note, drafts)}
          />
        )}
        {review && (
          <Action
            label="Keep"
            secondary
            disabled={busy}
            onPress={() => onKeep(note)}
          />
        )}
        <Action
          label="Delete"
          secondary
          disabled={busy}
          onPress={() => onDelete(note)}
        />
      </View>
    </View>
  );
}

export function TodayScreen({
  plan,
  notes,
  onCapture,
  onMakeTasks,
  onKeepNote,
  onDeleteNote,
  onShareNotes,
  ...actions
}: TaskActions & {
  plan: DayPlan;
  notes: Note[];
  onCapture: (kind: 'task' | 'note', text: string) => void;
  onMakeTasks: (note: Note, drafts: TaskDraft[]) => void;
  onKeepNote: (note: Note) => void;
  onDeleteNote: (note: Note) => void;
  onShareNotes: () => void;
}) {
  const { styles, palette } = useTheme();
  const [text, setText] = useState('');
  const { busy } = actions;
  const { today } = plan;
  const reviewing = new Set(plan.notesToReview.map(note => note.id));
  const stalled = new Set(plan.stalled.map(task => task.id));
  const capture = (kind: 'task' | 'note') => {
    onCapture(kind, text.trim());
    setText('');
    Keyboard.dismiss();
  };
  const noteProps = {
    today,
    busy,
    onMakeTasks,
    onKeep: onKeepNote,
    onDelete: onDeleteNote,
  };
  const section = { today, ...actions };
  return (
    <ScrollView
      contentContainerStyle={styles.library}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.eyebrow}>{describeFullDay(today)}</Text>
      <Text style={styles.pageTitle}>Today</Text>
      <View style={styles.card}>
        <TextInput
          style={styles.renameInput}
          value={text}
          onChangeText={setText}
          placeholder="Call the bank tomorrow"
          accessibilityLabel="Quick capture"
          placeholderTextColor={palette.muted}
          multiline
          maxLength={1200}
        />
        <View style={styles.cardActions}>
          <Action
            label="Add task"
            disabled={busy || !text.trim()}
            onPress={() => capture('task')}
          />
          <Action
            label="Save note"
            secondary
            disabled={busy || !text.trim()}
            onPress={() => capture('note')}
          />
        </View>
      </View>
      <TaskSection title="Overdue" tasks={plan.overdue} overdue {...section} />
      <TaskSection title="Due today" tasks={plan.dueToday} {...section} />
      {!plan.overdue.length && !plan.dueToday.length && (
        <Text style={styles.heroBody}>Nothing is due today.</Text>
      )}
      <TaskSection
        title="Not touched in a week"
        tasks={plan.stalled}
        {...section}
      />
      {!!plan.notesToReview.length && (
        <Text style={styles.sectionTitle}>Notes to review</Text>
      )}
      {plan.notesToReview.map(note => (
        <NoteCard key={note.id} note={note} review {...noteProps} />
      ))}
      {plan.week.map(({ day, tasks }) => (
        <TaskSection
          key={day}
          title={describeDay(day, today)}
          tasks={tasks}
          {...section}
        />
      ))}
      <TaskSection title="Later" tasks={plan.later} {...section} />
      <TaskSection
        title="No date"
        tasks={plan.undated.filter(task => !stalled.has(task.id))}
        {...section}
      />
      {!!notes.length && (
        <>
          <Text style={styles.sectionTitle}>Notes</Text>
          <Action
            label="Share all notes"
            secondary
            disabled={busy}
            onPress={onShareNotes}
          />
        </>
      )}
      {notes
        .filter(note => !reviewing.has(note.id))
        .map(note => (
          <NoteCard key={note.id} note={note} review={false} {...noteProps} />
        ))}
    </ScrollView>
  );
}

function describeFullDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date)
    .toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    })
    .toUpperCase();
}
