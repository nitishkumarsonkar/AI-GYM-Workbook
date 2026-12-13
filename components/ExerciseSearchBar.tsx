import React from 'react';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { FontAwesome6 } from '@expo/vector-icons';
import { Colors, Radii } from '../constants/theme';

type ExerciseSearchBarProps = {
  value: string;
  onChangeText: (text: string) => void;
  onSubmit: () => void;
  onClear?: () => void;
  placeholder?: string;
  isLoading?: boolean;
  style?: ViewStyle;
};

/**
 * Shared 44px-aligned search input and action button for exercise browsing screens.
 */
export default function ExerciseSearchBar({
  value,
  onChangeText,
  onSubmit,
  onClear,
  placeholder = 'Search exercises from ExerciseDB',
  isLoading = false,
  style,
}: ExerciseSearchBarProps) {
  const canSearch = value.trim().length > 0 && !isLoading;

  return (
    <View style={[styles.row, style]}>
      <View style={styles.inputWrap}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={Colors.slate}
          style={[
            styles.input,
            Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null,
          ]}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={onSubmit}
        />
        {value.length > 0 && onClear ? (
          <TouchableOpacity
            onPress={onClear}
            style={styles.clearBtn}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <FontAwesome6 name="xmark" size={14} color={Colors.slate} />
          </TouchableOpacity>
        ) : null}
      </View>

      <TouchableOpacity
        style={[styles.button, !canSearch && styles.buttonDisabled]}
        onPress={onSubmit}
        disabled={!canSearch}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Search exercises"
      >
        {isLoading ? (
          <ActivityIndicator color={Colors.white} size="small" />
        ) : (
          <Text style={styles.buttonText}>Search</Text>
        )}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inputWrap: {
    flex: 1,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radii.tile,
    backgroundColor: Colors.surface,
    paddingLeft: 14,
    paddingRight: 10,
    overflow: 'hidden',
  },
  input: {
    flex: 1,
    height: '100%',
    fontSize: 14,
    color: Colors.navy,
  },
  clearBtn: {
    paddingLeft: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  button: {
    height: 44,
    minWidth: 88,
    paddingHorizontal: 16,
    borderRadius: Radii.tile,
    backgroundColor: Colors.cobalt,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: Colors.white,
    fontSize: 14,
    fontWeight: '700',
  },
});
