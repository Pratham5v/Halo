import { useEffect, useRef, useState } from 'react';
import { BackHandler, Keyboard, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import type { Place } from '../api';
import { findForegroundPlace, LocationPermissionError, readQuietCoordinate } from '../foreground-place';
import { useAction, useSession } from '../session';
import {
  findMatchingSavedPlace,
  readSavedPlaces,
  removeSavedPlace,
  SAVED_PLACE_PRESETS,
  savedPlaceIcon,
  saveSavedPlace,
  type SavedPlace,
} from '../user-preferences';
import { PinDropMap } from './RealJourneyMap';
import { SavePlaceSheet } from './SavePlaceSheet';
import { Button, color, Copy, Dock, Field, Icon, Notice, Page, Quiet, Row, Strong } from './ui';

import { s, sf } from '../layout';
export type JourneyStop = { label: string; place: Place | null; current?: boolean };

export function PlacePicker({ origin, allowRecurring = false, onChoose, onBack }: {
  origin: boolean; allowRecurring?: boolean; onChoose: (stop: JourneyStop) => void; onBack: () => void;
}) {
  const { api, data } = useSession();
  const userId = data?.me.id;
  const lookup = useAction();
  const biasCoordRef = useRef<{ latitude: number; longitude: number } | null>(null);
  useEffect(() => {
    let active = true;
    void readQuietCoordinate().then(coord => {
      if (active && coord) biasCoordRef.current = coord;
    });
    return () => { active = false; };
  }, []);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[] | null>(null);
  const [located, setLocated] = useState<Place | null>(null);
  const [locationLabel, setLocationLabel] = useState('');
  const [saveLocated, setSaveLocated] = useState(false);
  const [manual, setManual] = useState(false);
  const [manualName, setManualName] = useState('');
  const [saveManual, setSaveManual] = useState(false);
  const [settings, setSettings] = useState(false);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>([]);
  const [editingSaved, setEditingSaved] = useState(false);
  const [presetLabel, setPresetLabel] = useState<string | null>(null);
  const [pendingSave, setPendingSave] = useState<Place | null>(null);

  useEffect(() => {
    let active = true;
    if (userId === undefined) return;
    void readSavedPlaces(userId).then(items => {
      if (active) setSavedPlaces(items);
    });
    return () => { active = false; };
  }, [userId]);

  const toStopFromSaved = (saved: SavedPlace): JourneyStop => ({
    label: saved.label,
    place: saved.latitude !== null && saved.longitude !== null
      ? {
        name: saved.name,
        address: saved.address || saved.name,
        latitude: saved.latitude,
        longitude: saved.longitude,
      }
      : null,
  });

  const trySavePlace = async (entry: {
    label: string;
    name: string;
    address: string;
    latitude: number | null;
    longitude: number | null;
  }) => {
    if (userId === undefined) return;
    try {
      const next = await saveSavedPlace(userId, entry);
      setSavedPlaces(next);
    } catch {
      // Never block choosing a stop if local storage fails transiently.
    }
  };

  const choose = async (place: Place) => {
    if (presetLabel && userId !== undefined) {
      const chosenLabel = presetLabel;
      await trySavePlace({
        label: chosenLabel,
        name: place.name,
        address: place.address,
        latitude: place.latitude,
        longitude: place.longitude,
      });
      setPresetLabel(null);
      onChoose({ label: chosenLabel, place });
      return;
    }
    onChoose({ label: place.name, place });
  };

  const confirmLocated = async () => {
    if (!located) return;
    const finalLabel = presetLabel || locationLabel.trim() || located.name;
    if ((presetLabel || saveLocated) && userId !== undefined) {
      await trySavePlace({
        label: finalLabel,
        name: located.name,
        address: located.address,
        latitude: located.latitude,
        longitude: located.longitude,
      });
      setPresetLabel(null);
    }
    onChoose({ label: finalLabel, place: located });
  };

  const confirmManual = async () => {
    const clean = manualName.trim();
    if (!clean) return;
    const finalLabel = presetLabel || clean;
    if ((presetLabel || saveManual) && userId !== undefined) {
      await trySavePlace({
        label: finalLabel,
        name: clean,
        address: '',
        latitude: null,
        longitude: null,
      });
      setPresetLabel(null);
    }
    onChoose({ label: finalLabel, place: null });
  };

  const handleRemoveSaved = async (id: string) => {
    if (userId === undefined) return;
    const next = await removeSavedPlace(userId, id);
    setSavedPlaces(next);
    if (next.length === 0) setEditingSaved(false);
  };

  const missingPresets = SAVED_PLACE_PRESETS.filter(
    preset => !savedPlaces.some(item => item.label.trim().toLowerCase() === preset.toLowerCase()),
  );

  const search = () => {
    if (!api || query.trim().length < 3) return;
    Keyboard.dismiss();
    setSettings(false);
    setLocated(null);
    setResults(null);
    void lookup.run(async () => setResults(await api.searchPlaces(query.trim(), biasCoordRef.current ?? located)));
  };
  const locate = () => {
    Keyboard.dismiss();
    setLocated(null);
    setResults(null);
    setSettings(false);
    setLocationLabel(presetLabel ?? '');
    setSaveLocated(Boolean(presetLabel));
    void lookup.run(async () => {
      try {
        setLocated(await findForegroundPlace());
      } catch (error) {
        if (error instanceof LocationPermissionError && !error.canAskAgain) setSettings(true);
        throw error;
      }
    });
  };

  useEffect(() => {
    if (Platform.OS !== 'android' || !manual) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setManual(false);
      return true;
    });
    return () => sub.remove();
  }, [manual]);

  return (
    <Page onBack={manual ? () => setManual(false) : onBack} headerTitle={origin ? 'Starting point' : 'Destination'} footer={manual ? <Dock><Button label={presetLabel ? `Save as ${presetLabel}` : 'Use this place'} icon="arrow-forward"
      disabled={!manualName.trim()} onPress={() => void confirmManual()} /></Dock> : undefined}>
      <Copy>{manual ? 'Use a name you’ll recognize.' : 'Search for a place or address.'}</Copy>

      {presetLabel ? (
        <View style={styles.presetBanner}>
          <Icon name={savedPlaceIcon(presetLabel)} size={16} tint={color.violet} />
          <Strong style={styles.presetBannerText}>Choose a place to save as {presetLabel}</Strong>
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => setPresetLabel(null)}
          >
            <Strong style={styles.presetBannerCancel}>Cancel</Strong>
          </Pressable>
        </View>
      ) : null}

      {manual ? (
        <View style={styles.manualWrap}>
          {!presetLabel ? (
            <View style={styles.quickLabelRow}>
              {SAVED_PLACE_PRESETS.map(preset => {
                const selected = manualName.trim().toLowerCase() === preset.toLowerCase();
                return (
                  <Pressable
                    key={preset}
                    accessibilityRole="button"
                    onPress={() => {
                      setManualName(preset);
                      setSaveManual(true);
                    }}
                    style={({ pressed }) => [
                      styles.labelChip,
                      selected && styles.labelChipSelected,
                      pressed && { opacity: 0.72 },
                    ]}
                  >
                    <Icon name={savedPlaceIcon(preset)} size={14} tint={selected ? color.violet : color.muted} />
                    <Strong style={selected ? styles.labelChipTextSelected : styles.labelChipText}>{preset}</Strong>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          <Field label="Place name" value={manualName} onChangeText={setManualName} maxLength={120}
            placeholder={origin ? 'e.g. Work' : 'e.g. Gym'} />
          {!presetLabel && userId !== undefined ? (
            <SaveToggle checked={saveManual} onToggle={() => setSaveManual(prev => !prev)} />
          ) : null}
        </View>
      ) : <>
        {!presetLabel && savedPlaces.length > 0 && !results?.length && !located ? (
          <View style={styles.savedSection}>
            <View style={styles.savedHeader}>
              <Strong style={styles.savedHeading}>Saved places</Strong>
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => setEditingSaved(prev => !prev)}
              >
                <Strong style={styles.savedAction}>{editingSaved ? 'Done' : 'Edit'}</Strong>
              </Pressable>
            </View>
            <View style={styles.panel}>
              {savedPlaces.map((saved, index) => (
                <View key={saved.id} style={[styles.savedRow, index > 0 && styles.savedDivider]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${saved.label}${saved.address ? `, ${saved.address}` : ''}`}
                    disabled={editingSaved}
                    onPress={() => onChoose(toStopFromSaved(saved))}
                    style={({ pressed }) => [styles.savedRowMain, pressed && { opacity: 0.65 }]}
                  >
                    <View style={styles.savedIcon}>
                      <Icon name={savedPlaceIcon(saved.label)} size={17} tint={color.violet} />
                    </View>
                    <View style={styles.savedCopy}>
                      <Strong style={styles.savedLabel}>{saved.label}</Strong>
                      <Quiet style={styles.savedSub}>
                        {saved.address && saved.address !== saved.name
                          ? `${saved.name} · ${saved.address}`
                          : saved.name}
                      </Quiet>
                    </View>
                  </Pressable>
                  {editingSaved ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${saved.label}`}
                      hitSlop={8}
                      onPress={() => void handleRemoveSaved(saved.id)}
                      style={({ pressed }) => [styles.removeBtn, pressed && { opacity: 0.6 }]}
                    >
                      <Icon name="trash-outline" size={17} tint={color.red} />
                    </Pressable>
                  ) : (
                    <Icon name="chevron-forward" size={16} tint={color.muted} />
                  )}
                </View>
              ))}
            </View>
          </View>
        ) : null}

        <View style={styles.search}>
          <Field label="Search places" value={query} onChangeText={value => { setQuery(value); setResults(null); lookup.clear(); }}
            editable={!lookup.busy} onSubmitEditing={search} returnKeyType="search" maxLength={160} placeholder="Place name, street or city" />
          <Button label="Search" onPress={search} disabled={lookup.busy || query.trim().length < 3} />
        </View>
        {lookup.busy ? <Quiet><Text maxFontSizeMultiplier={1.2} accessibilityLiveRegion="polite">Finding your place…</Text></Quiet> : null}
        <Notice text={lookup.error} />
        {settings && Platform.OS !== 'web' ? <Button label="Open location settings" variant="secondary" onPress={() => {
          void Linking.openSettings().catch(() => undefined);
        }} /> : null}
        {located ? <View style={styles.confirmation}>
          <Strong>{located.name}</Strong>
          {located.address ? <Quiet>{located.address}</Quiet> : <Quiet>Location found on this device.</Quiet>}
          <PinDropMap point={[located.longitude, located.latitude]} onSelect={([lng, lat]) => setLocated({ ...located, longitude: lng, latitude: lat })} />
          {!presetLabel ? (
            <View style={styles.quickLabelRow}>
              {SAVED_PLACE_PRESETS.map(preset => {
                const selected = locationLabel.trim().toLowerCase() === preset.toLowerCase();
                return (
                  <Pressable
                    key={preset}
                    accessibilityRole="button"
                    onPress={() => {
                      setLocationLabel(preset);
                      setSaveLocated(true);
                    }}
                    style={({ pressed }) => [
                      styles.labelChip,
                      styles.labelChipOnLilac,
                      selected && styles.labelChipSelected,
                      pressed && { opacity: 0.72 },
                    ]}
                  >
                    <Icon name={savedPlaceIcon(preset)} size={14} tint={selected ? color.violet : color.muted} />
                    <Strong style={selected ? styles.labelChipTextSelected : styles.labelChipText}>{preset}</Strong>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          <Field
            label={presetLabel ? `Label` : 'Place label (optional)'}
            value={presetLabel ?? locationLabel}
            editable={!presetLabel}
            onChangeText={text => {
              setLocationLabel(text);
              if (text.trim().length > 0) setSaveLocated(true);
            }}
            maxLength={120}
            placeholder="e.g. Home"
          />
          {!presetLabel && userId !== undefined ? (
            <SaveToggle checked={saveLocated} onToggle={() => setSaveLocated(prev => !prev)} />
          ) : null}
          <Button label={presetLabel ? `Save as ${presetLabel}` : 'Use this place'} onPress={() => void confirmLocated()} />
        </View> : null}
        {results?.length ? <View style={styles.results}>
          <Strong>Search results</Strong>
          <View style={styles.panel}>
            {results.map((place, i) => {
              const matched = findMatchingSavedPlace(savedPlaces, { label: place.name, place });
              return (
                <View key={`${place.latitude}/${place.longitude}/${i}`} style={[styles.resultRow, i > 0 && styles.savedDivider]}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void choose(place)}
                    style={({ pressed }) => [styles.resultMain, pressed && { opacity: 0.65 }]}
                  >
                    <Icon name={matched ? savedPlaceIcon(matched.label) : 'locate-outline'} tint={matched ? color.violet : color.lilacText} size={19} />
                    <View style={styles.savedCopy}>
                      <Strong>{matched ? `${matched.label} · ${place.name}` : place.name}</Strong>
                      {place.address === place.name ? null : <Quiet>{place.address}</Quiet>}
                    </View>
                  </Pressable>
                  {!presetLabel && userId !== undefined ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={matched ? `Saved as ${matched.label}` : `Save ${place.name}`}
                      hitSlop={10}
                      onPress={() => setPendingSave(place)}
                      style={({ pressed }) => [styles.bookmarkBtn, matched && styles.bookmarkBtnSaved, pressed && { opacity: 0.65 }]}
                    >
                      <Icon
                        name={matched ? 'checkmark' : 'bookmark-outline'}
                        size={16}
                        tint={matched ? color.violet : color.muted}
                      />
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
          </View>
          <Quiet>Search data © OpenStreetMap contributors</Quiet>
        </View> : results ? <Quiet>No places found. Try adding a city or enter the place manually.</Quiet> : null}
        <View style={styles.panel}>
          <Row title="Use current location" detail="Get a one-time location reading" leading={<Icon name="locate-outline" tint={color.violet} />}
            onPress={lookup.busy ? undefined : locate} />
          {allowRecurring && !presetLabel ? <Row title="Use current location each trip" detail="Confirm your starting point when you leave"
            leading={<Icon name="time-outline" tint={color.violet} />} onPress={lookup.busy ? undefined : () => onChoose({
              label: 'Current location', place: null, current: true,
            })} /> : null}
        </View>
        {!presetLabel && userId !== undefined && missingPresets.length > 0 && !results?.length && !located ? (
          <View style={styles.addPresetsWrap}>
            <Quiet style={styles.addPresetsLabel}>Save for quick picking</Quiet>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.addPresetsRow}>
              {missingPresets.map(preset => (
                <Pressable
                  key={preset}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${preset}`}
                  onPress={() => setPresetLabel(preset)}
                  style={({ pressed }) => [styles.addPresetPill, pressed && { opacity: 0.72 }]}
                >
                  <Icon name={savedPlaceIcon(preset)} size={14} tint={color.violet} />
                  <Strong style={styles.addPresetText}>Add {preset}</Strong>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}
        <Button label="Enter a place manually" variant="link" disabled={lookup.busy} onPress={() => {
          setManualName(presetLabel ?? query.trim().slice(0, 120));
          setSaveManual(Boolean(presetLabel));
          setManual(true);
        }} />
      </>}

      {pendingSave && userId !== undefined ? (
        <SavePlaceSheet
          name={pendingSave.name}
          address={pendingSave.address}
          initialLabel={findMatchingSavedPlace(savedPlaces, { label: pendingSave.name, place: pendingSave })?.label ?? ''}
          existing={savedPlaces}
          onSave={async label => {
            const next = await saveSavedPlace(userId, {
              label,
              name: pendingSave.name,
              address: pendingSave.address,
              latitude: pendingSave.latitude,
              longitude: pendingSave.longitude,
            });
            setSavedPlaces(next);
            setPendingSave(null);
          }}
          onClose={() => setPendingSave(null)}
        />
      ) : null}
    </Page>
  );
}

function SaveToggle({ checked, onToggle }: { checked: boolean; onToggle: () => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={onToggle}
      style={({ pressed }) => [styles.saveToggle, pressed && { opacity: 0.72 }]}
    >
      <View style={[styles.checkbox, checked && styles.checkboxOn]}>
        {checked ? <Icon name="checkmark" size={13} tint={color.white} /> : null}
      </View>
      <Strong style={styles.saveToggleText}>Save for future trips</Strong>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  heading: { gap: s(4) },
  search: { gap: s(8) },
  panel: { borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFCFA', borderRadius: s(15), paddingHorizontal: s(12) },
  results: { gap: s(8) },
  confirmation: { padding: s(13), backgroundColor: color.lilac, borderRadius: s(15), gap: s(10) },
  manualWrap: { gap: s(12) },
  presetBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    backgroundColor: color.lilac,
    borderWidth: 1,
    borderColor: '#D8C8F2',
    borderRadius: s(12),
    paddingHorizontal: s(12),
    paddingVertical: s(10),
  },
  presetBannerText: { flex: 1, fontSize: sf(13.5), color: color.ink },
  presetBannerCancel: { fontSize: sf(13), color: color.violet },
  savedSection: { gap: s(8) },
  savedHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  savedHeading: { fontSize: sf(15), color: color.ink },
  savedAction: { fontSize: sf(13.5), color: color.violet },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: s(10), minHeight: s(56), paddingVertical: s(8) },
  savedRowMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: s(11) },
  savedDivider: { borderTopWidth: 1, borderColor: color.line },
  savedIcon: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    backgroundColor: color.lilac,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savedCopy: { flex: 1, minWidth: 0, gap: 1 },
  savedLabel: { fontSize: sf(15), lineHeight: sf(19), color: color.ink },
  savedSub: { fontSize: sf(12.5), lineHeight: sf(16), color: color.muted },
  removeBtn: { padding: s(6) },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: s(8), minHeight: s(56), paddingVertical: s(9) },
  resultMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: s(11) },
  bookmarkBtn: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    backgroundColor: '#F6F2FA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookmarkBtnSaved: { backgroundColor: color.lilac },
  quickLabelRow: { flexDirection: 'row', flexWrap: 'wrap', gap: s(7) },
  labelChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    minHeight: s(36),
    paddingHorizontal: s(11),
    borderRadius: 999,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: '#FFFCFA',
  },
  labelChipOnLilac: { backgroundColor: '#FFFFFF', borderColor: '#D8C8F2' },
  labelChipSelected: { backgroundColor: color.lilac, borderColor: color.violet },
  labelChipText: { fontSize: sf(13), color: color.ink },
  labelChipTextSelected: { fontSize: sf(13), color: color.violet },
  saveToggle: { flexDirection: 'row', alignItems: 'center', gap: s(9), paddingVertical: s(4) },
  checkbox: {
    width: s(20),
    height: s(20),
    borderRadius: s(6),
    borderWidth: 1.5,
    borderColor: '#BBA7C4',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: color.violet, borderColor: color.violet },
  saveToggleText: { fontSize: sf(13.5), color: color.ink },
  addPresetsWrap: { gap: s(7) },
  addPresetsLabel: { fontSize: sf(12.5), color: color.muted },
  addPresetsRow: { gap: s(8) },
  addPresetPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    minHeight: s(38),
    paddingHorizontal: s(12),
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#E1D5EE',
    backgroundColor: '#FFFCFA',
  },
  addPresetText: { fontSize: sf(13), color: color.ink },
});
