import { useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';

import {
  SAVED_PLACE_PRESETS,
  savedPlaceIcon,
  type SavedPlace,
} from '../user-preferences';
import { Button, color, Field, Icon, Quiet, Strong } from './ui';

export function SavePlaceSheet({
  name,
  address,
  initialLabel = '',
  existing,
  onSave,
  onClose,
}: {
  name: string;
  address?: string;
  initialLabel?: string;
  existing: SavedPlace[];
  onSave: (label: string) => Promise<void> | void;
  onClose: () => void;
}) {
  const [label, setLabel] = useState(initialLabel);
  const [saving, setSaving] = useState(false);

  const trimmed = label.trim();
  const replaces = trimmed
    ? existing.find(item => item.label.trim().toLowerCase() === trimmed.toLowerCase())
    : undefined;

  const submit = async () => {
    if (!trimmed || saving) return;
    Keyboard.dismiss();
    setSaving(true);
    try {
      await onSave(trimmed);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal transparent animationType="slide" visible onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior="padding"
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
      >
        <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Close" onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.handle} accessible={false} />
          <View style={styles.header}>
            <Strong style={styles.title}>Save place</Strong>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              hitSlop={10}
              onPress={onClose}
              style={({ pressed }) => [styles.closeBtn, pressed && { opacity: 0.6 }]}
            >
              <Icon name="close-circle-outline" size={22} tint={color.muted} />
            </Pressable>
          </View>

          <View style={styles.preview}>
            <View style={styles.previewIcon}>
              <Icon name="pin-outline" size={18} tint={color.violet} />
            </View>
            <View style={styles.previewCopy}>
              <Strong style={styles.previewName}>{name}</Strong>
              {address && address !== name ? <Quiet style={styles.previewAddress}>{address}</Quiet> : null}
            </View>
          </View>

          <View style={styles.presets} accessibilityRole="radiogroup" accessibilityLabel="Quick labels">
            {SAVED_PLACE_PRESETS.map(preset => {
              const selected = trimmed.toLowerCase() === preset.toLowerCase();
              return (
                <Pressable
                  key={preset}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  onPress={() => setLabel(preset)}
                  style={({ pressed }) => [
                    styles.presetChip,
                    selected && styles.presetChipSelected,
                    pressed && { opacity: 0.72 },
                  ]}
                >
                  <Icon
                    name={savedPlaceIcon(preset)}
                    size={15}
                    tint={selected ? color.violet : color.muted}
                  />
                  <Strong style={selected ? styles.presetTextSelected : styles.presetText}>
                    {preset}
                  </Strong>
                </Pressable>
              );
            })}
          </View>

          <Field
            label="Label"
            value={label}
            onChangeText={setLabel}
            maxLength={40}
            autoCapitalize="words"
            returnKeyType="done"
            onSubmitEditing={() => void submit()}
            placeholder="e.g. Home, Studio, Mum’s"
          />

          {replaces ? (
            <Quiet style={styles.replaceHint}>
              This will replace your saved “{replaces.label}” address.
            </Quiet>
          ) : null}

          <View style={styles.actions}>
            <Button
              label={replaces ? `Update ${replaces.label}` : 'Save place'}
              icon="bookmark-outline"
              busy={saving}
              disabled={!trimmed}
              onPress={() => void submit()}
            />
            <Button label="Cancel" variant="link" disabled={saving} onPress={onClose} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(28, 21, 58, 0.42)',
  },
  sheet: {
    backgroundColor: '#FFFCFA',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 22,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 32 : 24,
    gap: 14,
  },
  handle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#DDD2E2',
    marginBottom: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 19,
    lineHeight: 24,
    color: color.ink,
  },
  closeBtn: {
    padding: 4,
  },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: '#F6F2FA',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E9DFEE',
  },
  previewIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  previewName: {
    fontSize: 14.5,
    lineHeight: 19,
    color: color.ink,
  },
  previewAddress: {
    fontSize: 12.5,
    lineHeight: 16,
    color: color.muted,
  },
  presets: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  presetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 13,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFFFF',
  },
  presetChipSelected: {
    backgroundColor: color.lilac,
    borderColor: color.violet,
  },
  presetText: {
    fontSize: 13.5,
    color: color.ink,
  },
  presetTextSelected: {
    fontSize: 13.5,
    color: color.violet,
  },
  replaceHint: {
    fontSize: 12.5,
    lineHeight: 17,
    color: color.lilacText,
    marginTop: -6,
  },
  actions: {
    gap: 4,
    marginTop: 2,
  },
});
