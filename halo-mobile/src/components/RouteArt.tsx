import { useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Polyline, Rect, Stop, Text as MapText } from 'react-native-svg';

import { Quiet, Strong, color } from './ui';

const roads = [
  'M-20 72 Q88 69 131 100 T230 79 T414 16',
  'M-20 111 Q77 111 143 135 T280 91 T420 55',
  'M-14 156 Q61 152 125 167 T274 139 T406 85',
  'M-20 202 Q77 190 143 206 T270 162 T410 130',
  'M-18 234 Q96 217 164 232 T288 190 T433 174',
  'M30 -12 Q62 41 55 83 T92 233',
  'M92 -12 Q107 41 97 105 T122 246',
  'M145 -12 Q155 38 147 86 T180 249',
  'M201 -12 Q197 55 215 93 T215 250',
  'M256 -12 Q250 58 267 97 T270 263',
  'M307 -12 Q305 49 325 89 T309 263',
  'M366 -12 Q369 50 378 75 T366 262',
  'M0 35 Q78 44 117 54 T254 39 T402 -12',
];
const route = 'M34 174 C70 145 109 172 131 149 S176 118 204 126 S233 115 244 87 S274 76 299 65';

export function RouteArt({ origin, destination, children }: { origin: string; destination: string; children: ReactNode }) {
  const { width, height } = useWindowDimensions();
  const artHeight = width < 360 ? (height < 710 ? 72 : 89) : height < 710 ? 96 : 124;
  return (
    <View style={styles.hero}>
      <View style={styles.roadBackground} pointerEvents="none" accessible={false}>
        <Svg viewBox="0 0 390 238" preserveAspectRatio="xMidYMid slice" width="100%" height="100%" aria-hidden>
          <Rect width="390" height="238" fill="#F1E8F5" />
          <G fill="#E9E9D9">
            <Path d="M19 98 Q43 88 62 94 L70 113 L55 135 L24 131 L13 116 Z" />
            <Path d="M274 19 L309 10 L324 18 L315 39 L285 41 Z" />
            <Path d="M285 161 L310 151 L326 164 L318 187 L290 187 L280 178 Z" />
            <Path d="M115 188 L136 186 L154 202 L140 217 L112 209 Z" />
          </G>
          <Path d="M432 133 C340 134 326 200 238 212 C180 221 173 243 148 254" stroke="#DDD6ED" fill="none" strokeWidth="16" />
          <G fill="none" strokeLinecap="round">
            {roads.map((road) => <Path key={road} d={road} stroke="#E0D3E7" strokeWidth="3.5" />)}
            {roads.map((road) => <Path key={road} d={road} stroke="#FFFDF8" strokeWidth="2" />)}
            <Path d="M-12 191 C59 207 68 159 132 153 S220 148 247 106 S302 50 398 39" stroke="#FFFCF8" strokeWidth="6" />
          </G>
        </Svg>
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" aria-hidden>
          <Defs>
            <LinearGradient id="halo-map-fade" x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor={color.paper} stopOpacity={1} />
              <Stop offset="35%" stopColor={color.paper} stopOpacity={0} />
              <Stop offset="78%" stopColor={color.paper} stopOpacity={0} />
              <Stop offset="100%" stopColor={color.paper} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#halo-map-fade)" />
        </Svg>
      </View>
      <View style={styles.heading}>{children}</View>
      <View accessibilityRole="image" accessibilityLabel={`Route illustration: ${origin} to ${destination}`} style={{ height: artHeight }}>
        <Svg viewBox="0 34 390 164" width="100%" height="100%" aria-hidden>
          <Path d={route} fill="none" stroke="#FFFFFF" strokeWidth="10" strokeLinecap="round" />
          <Path d={route} fill="none" stroke={color.violet} strokeWidth="5.5" strokeLinecap="round" />
          <Circle cx="34" cy="174" r="8" fill={color.violet} stroke="#FFFFFF" strokeWidth="2.5" />
          <Circle cx="299" cy="65" r="27" fill="#825FFC" fillOpacity={0.16} />
          <Circle cx="299" cy="65" r="20" fill="#825FFC" fillOpacity={0.21} />
          <Circle cx="299" cy="65" r="14" fill={color.violet} />
          {destination.toLowerCase() === 'home' ? (
            <Path d="M292 65 L299 59 L306 65 L304 65 L304 71 L301 71 L301 67 L297 67 L297 71 L294 71 L294 65 Z" fill="#FFFFFF" />
          ) : (
            <G>
              <Path d="M299 72 C297 69 294 66 294 63 A5 5 0 0 1 304 63 C304 66 301 69 299 72Z" fill="#FFFFFF" />
              <Circle cx="299" cy="63" r="1.6" fill={color.violet} />
            </G>
          )}
        </Svg>
      </View>
      <View style={styles.caption}>
        <Quiet>{origin} → {destination} · Route illustration</Quiet>
      </View>
    </View>
  );
}

export function Milestones({ left, right }: { left: string; right: string }) {
  return (
    <View style={styles.milestones}>
      <Svg width="100%" height={30} viewBox="0 0 288 30" preserveAspectRatio="none" aria-hidden>
        <Path d="M8 21 C98 21 106 8 164 8 H280" fill="none" stroke={color.violet} strokeWidth={2} />
        <Circle cx={8} cy={21} r={5} fill={color.violet} />
        <Circle cx={280} cy={8} r={5} fill={color.paper} stroke={color.violet} strokeWidth={2} />
      </Svg>
      <View style={styles.milestoneLabels}>
        <View><Strong>Left</Strong><Quiet>{left}</Quiet></View>
        <View style={{ alignItems: 'flex-end' }}><Strong>Expected arrival</Strong><Quiet>{right}</Quiet></View>
      </View>
    </View>
  );
}

const journeyRoute = [
  [41, 80], [61, 79], [81, 73], [101, 65], [121, 59], [141, 57], [161, 58], [181, 56],
  [201, 48], [221, 37], [241, 31], [261, 30], [281, 31], [301, 28], [321, 22], [338, 20],
];
const wholeRoute = journeyRoute.map(point => point.join(',')).join(' ');

function JourneySurroundings() {
  return (
    <>
      <Path d="M49 42 83 29 107 48 100 76 66 84 47 66ZM254 87l31-12 36 12 5 27-28 14-37-12ZM25 315l41-14 23 15-7 32-31 12-30-15ZM282 354l33-14 30 12 8 28-32 22-31-11ZM106 440l32-10 26 15-5 26-31 11-21-17Z" fill="#DFE6D5" />
      <Path d="M420 246C366 227 325 255 282 283S196 316 174 367 139 429 104 467 45 529 5 555"
        fill="none" stroke="#D7CCEB" strokeWidth="13" />
      <G fill="none" stroke="#FFFCF8" strokeLinecap="round">
        <Path strokeWidth="4" d="M-22 61C74 55 109 102 193 91S310 47 412 61M-20 287C87 260 116 299 188 297S307 234 414 251M-18 402C71 402 140 377 202 388S309 399 413 364" />
        <Path strokeWidth="2.2" d="M-17 22C71 16 107 57 188 53S321 17 412 27M-18 102C79 82 115 140 183 126S303 89 412 103M-20 149C61 127 123 177 198 161S299 134 414 143M-18 236C66 206 133 240 197 234S315 190 412 203M-19 333C95 319 136 343 194 339S307 292 412 310M-25 455C70 448 133 419 210 440S329 455 414 419M-19 502C74 490 112 470 194 483S320 510 414 476M32-20C38 76 70 126 56 191S80 297 93 364 96 466 119 557M105-20C106 48 135 105 122 180S138 290 161 362 145 482 175 557M174-20C166 56 211 124 195 189S220 307 230 371 218 481 255 555M249-20C229 71 288 129 272 196S281 301 302 368 280 473 319 555M331-20C320 76 360 116 347 201S371 314 365 392 346 501 383 557" />
      </G>
    </>
  );
}

export function JourneyMap({ origin, destination, progress, height }: { origin: string; destination: string; progress: number; height?: number }) {
  const [mapWidth, setMapWidth] = useState(390);
  const expanded = height !== undefined;
  const drawingHeight = expanded ? 390 * height / mapWidth : 116;
  const routeTop = expanded ? Math.max(28, (drawingHeight - 116) * 0.55) : 0;
  const step = Math.min(Math.max(progress, 0), 1) * (journeyRoute.length - 1);
  const index = Math.min(Math.floor(step), journeyRoute.length - 2);
  const [x, y] = journeyRoute[index];
  const [nextX, nextY] = journeyRoute[index + 1];
  const fraction = step - index;
  const position = [x + (nextX - x) * fraction, y + (nextY - y) * fraction];
  const coveredRoute = [...journeyRoute.slice(0, index + 1), position].map(point => point.join(',')).join(' ');

  return (
    <View style={expanded ? { height, overflow: 'hidden' } : styles.journeyMap} accessibilityRole="image"
      onLayout={expanded ? event => {
        const width = event.nativeEvent.layout.width;
        if (width > 0) setMapWidth(width);
      } : undefined}
      accessibilityLabel={`Illustrated route from ${origin} to ${destination}. ${Math.round(progress * 100)} percent complete.`}>
      <Svg viewBox={`0 0 390 ${drawingHeight}`} width="100%" height="100%" preserveAspectRatio={expanded ? 'xMidYMid meet' : 'none'} aria-hidden>
        <Defs>
          <LinearGradient id="live-map-fade" x1="0%" y1="0%" x2="0%" y2="100%">
            <Stop offset="0" stopColor={color.paper} />
            <Stop offset=".16" stopColor={color.paper} stopOpacity={0} />
            <Stop offset=".84" stopColor={color.paper} stopOpacity={0} />
            <Stop offset="1" stopColor={color.paper} />
          </LinearGradient>
        </Defs>
        <Rect width="390" height={drawingHeight} fill="#EDE3F4" />
        {expanded ? <JourneySurroundings /> : <>
          <Path d="M19 8l37 5 17 26-29 11-31-12zM280 17l32-5 19 19-9 19-31-6zM303 90l30-13 26 10 7 25-45 2z" fill="#DFE6D5" />
          <Path d="M421 45 C348 42 305 87 257 95 S170 96 125 119" fill="none" stroke="#D7CCEB" strokeWidth="12" />
          <G transform="translate(0 -76)" fill="none" stroke="#FFFCF8" strokeWidth="2.3">
            {roads.map(road => <Path key={road} d={road} />)}
            <Path d="M-12 191 C59 207 68 159 132 153 S220 148 247 106 S302 50 398 39" strokeWidth="6" />
          </G>
          <Rect width="390" height="116" fill="url(#live-map-fade)" />
        </>}
        <G transform={`translate(0 ${routeTop})`}>
          <Polyline points={wholeRoute} fill="none" stroke="#FFFCFA" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
          <Polyline points={wholeRoute} fill="none" stroke="#8069BA" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="5 5" />
          <Polyline points={coveredRoute} fill="none" stroke={color.violet} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
          <Circle cx="41" cy="80" r={expanded ? 7 : 5.2} fill={expanded ? color.white : color.violet}
            stroke={expanded ? color.violet : color.white} strokeWidth="2" />
          <G transform="translate(338 20)">
            {expanded ? <Circle r="25" fill="#CEC0F6" opacity=".65" /> : null}
            <Circle r={expanded ? 16 : 10} fill={expanded ? color.violet : '#EDE4F9'} stroke={expanded ? color.white : '#7657BB'} strokeWidth={expanded ? 2 : 1.2} />
            <Path d="m-5 0 5-4 5 4m-9-1v6h8v-6" fill="none" stroke={expanded ? color.white : '#553897'} strokeWidth="1.3" strokeLinecap="round" />
        </G>
        <Circle cx={position[0]} cy={position[1]} r="12" fill="#AE96FA" opacity=".55" />
        <Circle cx={position[0]} cy={position[1]} r="6.5" fill={color.violet} stroke={color.white} strokeWidth="2" />
        {expanded ? <>
          <Rect x="9" y="94" width="64" height="19" rx="9.5" fill={color.white} />
          <Rect x="306" y="44" width="64" height="19" rx="9.5" fill={color.white} />
        </> : null}
        <MapText x="41" y={expanded ? 107 : 99} textAnchor="middle" fontSize={expanded ? 10 : 12}
          fontFamily={expanded ? 'DMSans_700Bold' : undefined} fontWeight={expanded ? undefined : '700'} fill={color.ink}>
          {origin.length > 11 ? `${origin.slice(0, 10)}…` : origin}
        </MapText>
        <MapText x="338" y={expanded ? 57 : 46} textAnchor="middle" fontSize={expanded ? 10 : 12}
          fontFamily={expanded ? 'DMSans_700Bold' : undefined} fontWeight={expanded ? undefined : '700'} fill={color.ink}>
          {destination.length > 11 ? `${destination.slice(0, 10)}…` : destination}
        </MapText>
        </G>
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { marginHorizontal: -22, overflow: 'hidden' },
  roadBackground: { position: 'absolute', left: 0, right: 0, bottom: 16, height: '84%' },
  heading: { paddingHorizontal: 22, gap: 7 },
  caption: { paddingHorizontal: 22, paddingBottom: 2 },
  journeyMap: { height: 116, marginHorizontal: -22, overflow: 'hidden' },
  milestones: { backgroundColor: color.lilac, padding: 21, borderRadius: 16, gap: 7 },
  milestoneLabels: { alignItems: 'flex-start', justifyContent: 'space-between', flexDirection: 'row' },
});
