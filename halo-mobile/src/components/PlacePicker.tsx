import { useState } from 'react';
import { Keyboard, Linking, Platform, StyleSheet, Text, View } from 'react-native';

import type { Place } from '../api';
import { findForegroundPlace, LocationPermissionError } from '../foreground-place';
import { useAction, useSession } from '../session';
import { PinDropMap } from './RealJourneyMap';
import { Button, color, Copy, Dock, Field, Icon, Notice, Page, Quiet, Row, Strong, Title } from './ui';

export type JourneyStop = { label: string; place: Place | null; current?: boolean };

export function PlacePicker({ origin, allowRecurring = false, onChoose, onBack }: {
  origin: boolean; allowRecurring?: boolean; onChoose: (stop: JourneyStop) => void; onBack: () => void;
}) {
  const { api } = useSession();
  const lookup = useAction();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[] | null>(null);
  const [located, setLocated] = useState<Place | null>(null);
  const [locationLabel, setLocationLabel] = useState('');
  const [manual, setManual] = useState(false);
  const [manualName, setManualName] = useState('');
  const [settings, setSettings] = useState(false);

  const choose = (place: Place) => onChoose({ label: place.name, place });
  const search = () => {
    if (!api || query.trim().length < 3) return;
    Keyboard.dismiss();
    setSettings(false);
    setLocated(null);
    setResults(null);
    void lookup.run(async () => setResults(await api.searchPlaces(query.trim())));
  };
  const locate = () => {
    Keyboard.dismiss();
    setLocated(null);
    setResults(null);
    setSettings(false);
    setLocationLabel('');
    void lookup.run(async () => {
      try {
        setLocated(await findForegroundPlace());
      } catch (error) {
        if (error instanceof LocationPermissionError && !error.canAskAgain) setSettings(true);
        throw error;
      }
    });
  };

  return (
    <Page onBack={manual ? () => setManual(false) : onBack} footer={manual ? <Dock><Button label="Use this place" icon="arrow-forward"
      disabled={!manualName.trim()} onPress={() => onChoose({ label: manualName.trim(), place: null })} /></Dock> : undefined}>
      <View style={styles.heading}>
        <Title compact>{origin ? 'Starting point' : 'Destination'}</Title>
        <Copy>{manual ? 'Use a name you’ll recognize.' : 'Search for a place or address.'}</Copy>
      </View>
      {manual ? <Field label="Place name" value={manualName} onChangeText={setManualName} maxLength={120}
        placeholder={origin ? 'e.g. Work' : 'e.g. Gym'} /> : <>
        <View style={styles.search}>
          <Field label="Search places" value={query} onChangeText={value => { setQuery(value); setResults(null); lookup.clear(); }}
            editable={!lookup.busy} onSubmitEditing={search} returnKeyType="search" maxLength={160} placeholder="Place name, street or city" />
          <Button label="Search" onPress={search} disabled={lookup.busy || query.trim().length < 3} />
        </View>
        {lookup.busy ? <Quiet><Text accessibilityLiveRegion="polite">Finding your place…</Text></Quiet> : null}
        <Notice text={lookup.error} />
        {settings && Platform.OS !== 'web' ? <Button label="Open location settings" variant="secondary" onPress={() => {
          void Linking.openSettings().catch(() => undefined);
        }} /> : null}
        {located ? <View style={styles.confirmation}>
          <Strong>{located.name}</Strong>
          {located.address ? <Quiet>{located.address}</Quiet> : <Quiet>Location found on this device.</Quiet>}
          <PinDropMap point={[located.longitude, located.latitude]} onSelect={([lng, lat]) => setLocated({ ...located, longitude: lng, latitude: lat })} />
          <Field label="Place label (optional)" value={locationLabel} onChangeText={setLocationLabel} maxLength={120} placeholder="e.g. Home" />
          <Button label="Use this place" onPress={() => onChoose({ label: locationLabel.trim() || located.name, place: located })} />
        </View> : null}
        {results?.length ? <View style={styles.results}>
          <Strong>Search results</Strong>
          <View style={styles.panel}>
            {results.map((place, i) => <Row key={`${place.latitude}/${place.longitude}/${i}`} title={place.name}
              detail={place.address === place.name ? undefined : place.address} leading={<Icon name="locate-outline" tint={color.lilacText} />}
              onPress={() => choose(place)} />)}
          </View>
          <Quiet>Search data © OpenStreetMap contributors</Quiet>
        </View> : results ? <Quiet>No places found. Try adding a city or enter the place manually.</Quiet> : null}
        <View style={styles.panel}>
          <Row title="Use current location" detail="Get a one-time location reading" leading={<Icon name="locate-outline" tint={color.violet} />}
            onPress={lookup.busy ? undefined : locate} />
          {allowRecurring ? <Row title="Use current location each trip" detail="Confirm your starting point when you leave"
            leading={<Icon name="time-outline" tint={color.violet} />} onPress={lookup.busy ? undefined : () => onChoose({
              label: 'Current location', place: null, current: true,
            })} /> : null}
        </View>
        <Button label="Enter a place manually" variant="link" disabled={lookup.busy} onPress={() => {
          setManualName(query.trim().slice(0, 120)); setManual(true);
        }} />
      </>}
    </Page>
  );
}

const styles = StyleSheet.create({
  heading: { gap: 4 },
  search: { gap: 8 },
  panel: { borderWidth: 1, borderColor: color.line, backgroundColor: '#FFFCFA', borderRadius: 15, paddingHorizontal: 12 },
  results: { gap: 8 },
  confirmation: { padding: 13, backgroundColor: color.lilac, borderRadius: 15, gap: 8 },
});
