import React from 'react';
import { Pressable, Text } from 'react-native';
import { useTheme } from './theme';

export function Action({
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
  const { styles, palette } = useTheme();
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
      <Text style={[styles.actionText, secondary && { color: palette.accent }]}>
        {label}
      </Text>
    </Pressable>
  );
}
