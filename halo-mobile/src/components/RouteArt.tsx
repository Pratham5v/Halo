import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedProps,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, G, LinearGradient, Path, Polyline, RadialGradient, Rect, Stop, Text as MapText } from 'react-native-svg';

import { s, useResponsiveLayout } from '../layout';
import { CHRISTMAS_PALETTE, useSeasonalTheme } from '../seasonal-theme';
import { FestiveSantaHat, FestiveSleigh, FestiveSnow } from './ChristmasDecor';
import { AmbientBreath } from './Motion';
import { Avatar, Quiet, Strong, color } from './ui';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);
const ROUTE_DASH_PERIOD = 440;

export const roads = [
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
const heroRoutes = [
  { path: 'M34 174 C70 145 109 172 131 149 S176 118 204 126 S233 115 244 87 S274 76 299 65', from: [34, 174], to: [299, 65] },
  { path: 'M43 182 C72 141 97 168 119 139 S172 109 196 122 S242 142 262 101 S294 79 326 84', from: [43, 182], to: [326, 84] },
  { path: 'M44 144 C82 130 109 167 145 158 S194 116 218 124 S267 132 283 91 S312 57 344 65', from: [44, 144], to: [344, 65] },
  { path: 'M40 179 C81 190 105 175 119 146 S160 115 184 125 S215 144 239 111 S276 93 307 78', from: [40, 179], to: [307, 78] },
];
export const surroundingRoads = [
  'M-18 -128 C76 -108 99 -148 170 -118 S300 -77 416 -121M-15 -67 C64 -54 115 -93 175 -65 S301 -45 413 -84',
  'M-15 -22 C65 -30 116 17 190 -4 S286 -38 408 -28M31 -154 C14 -87 31 -51 30 -12M92 -154 C115 -98 83 -53 92 -12',
  'M145 -154 C124 -103 153 -49 145 -12M201 -154 C184 -107 215 -63 201 -12M256 -154 C275 -110 237 -81 256 -12',
  'M307 -142 C330 -89 299 -47 307 -12M366 -136 C350 -86 373 -44 366 -12',
  'M-25 280 C44 254 97 292 157 277 S300 243 412 265M-29 337 C72 307 124 363 193 328 S310 312 425 300',
  'M-27 392 C71 349 109 407 191 379 S319 354 421 361M92 233 C105 271 79 344 107 414M122 246 C116 284 147 356 135 417',
  'M180 249 C194 298 161 342 188 419M215 250 C226 292 219 365 241 418M270 263 C267 297 290 343 288 416',
  'M309 263 C332 300 293 372 329 429M366 262 C360 308 399 367 381 416',
];

export function RouteArt({ origin, destination, profileName, profileAvatar, variant, children, controls, heightLimit }: {
  origin?: string; destination?: string; profileName?: string; profileAvatar?: string | null; variant: number; children: ReactNode; controls: ReactNode; heightLimit?: number;
}) {
  const { height, short, compact, tight } = useResponsiveLayout();
  const [layout, setLayout] = useState({ width: 390, height: 440 });
  const [mapCenter, setMapCenter] = useState(240);
  const pulse = useSharedValue(0);
  const travel = useSharedValue(0);
  const seasonal = useSeasonalTheme();
  const mapBase = seasonal.useFrostMap ? CHRISTMAS_PALETTE.mapBg : '#F1E8F5';
  const mapGlow = seasonal.useFrostMap ? CHRISTMAS_PALETTE.mapGlow : '#DFD4FA';
  const routeInk = seasonal.isChristmas ? seasonal.accent : color.violet;
  const sheenInk = seasonal.isChristmas ? '#F6D78E' : '#FFFFFF';
  const pinInk = seasonal.isChristmas ? seasonal.accent : color.violet;
  const haloInk = seasonal.isChristmas ? CHRISTMAS_PALETTE.gold : '#825FFC';
  useEffect(() => {
    pulse.set(
      withRepeat(
        withTiming(1, { duration: 2800, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System }),
        -1,
        false,
      ),
    );
    // Calm 3.2s glide followed by a 3.0s quiet rest gap.
    travel.set(
      withRepeat(
        withSequence(
          withTiming(1, { duration: 3200, easing: Easing.inOut(Easing.cubic), reduceMotion: ReduceMotion.System }),
          withDelay(3000, withTiming(0, { duration: 0 })),
        ),
        -1,
        false,
      ),
    );
    return () => {
      cancelAnimation(pulse);
      cancelAnimation(travel);
    };
  }, [pulse, travel]);
  const haloProps = useAnimatedProps(() => {
    const p = pulse.get();
    return {
      r: 15 + 22 * p,
      fillOpacity: 0.34 * (1 - p),
    };
  });
  const travelProps = useAnimatedProps(() => {
    const t = travel.get();
    return {
      strokeDashoffset: ROUTE_DASH_PERIOD * (1 - t),
      opacity: t <= 0.01 || t >= 0.99 ? 0 : t < 0.1 ? t / 0.1 : t > 0.88 ? (1 - t) / 0.12 : 0.92,
    };
  });
  const drawingHeight = layout.height * 390 / layout.width;
  const drawingTop = 120 - mapCenter * 390 / layout.width;
  const route = heroRoutes[variant % heroRoutes.length];
  const [fromX, fromY] = route.from;
  const [toX, toY] = route.to;
  const label = origin && destination ? `${origin} → ${destination}` : undefined;
  const reserve = Math.round((tight ? 344 : compact ? 328 : 312) * (compact ? 0.92 : 1));
  const maxFraction = short ? 0.56 : compact ? 0.58 : 0.595;
  const desiredHeight = Math.min(height * maxFraction, height - reserve);
  const minHero = Math.round((short ? 236 : compact ? 264 : 292));
  return (
    <View style={[styles.hero, { minHeight: Math.max(minHero, Math.min(desiredHeight, heightLimit ?? desiredHeight)) }]}
      onLayout={({ nativeEvent: { layout: next } }) => {
        if (next.width > 0 && next.height > 0) setLayout({ width: next.width, height: next.height });
      }}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false}>
        <Svg viewBox={`0 ${drawingTop} 390 ${drawingHeight}`} width="100%" height="100%" aria-hidden>
          <Rect y={drawingTop} width="390" height={drawingHeight} fill={mapBase} />
          <G fill={seasonal.useFrostMap ? CHRISTMAS_PALETTE.mapPark : '#E9E9D9'}>
            <Path d="M19 98 Q43 88 62 94 L70 113 L55 135 L24 131 L13 116 Z" />
            <Path d="M274 19 L309 10 L324 18 L315 39 L285 41 Z" />
            <Path d="M285 161 L310 151 L326 164 L318 187 L290 187 L280 178 Z" />
            <Path d="M115 188 L136 186 L154 202 L140 217 L112 209 Z" />
            <Path d="M49 -82 L83 -93 L103 -73 L97 -50 L64 -43 L47 -60 Z M258 -29 L291 -36 L322 -24 L314 3 L282 7 Z M30 257 L67 252 L80 276 L68 301 L34 294 Z M245 296 L275 280 L305 290 L289 324 L260 333 Z M324 332 L357 320 L381 342 L363 368 L331 365 Z" />
          </G>
          <Path d="M432 133 C340 134 326 200 238 212 C180 221 173 243 148 254 S97 281 94 321 S51 364 -14 387" stroke="#DDD6ED" fill="none" strokeWidth="16" />
          <G fill="none" strokeLinecap="round">
            {roads.map((road) => <Path key={road} d={road} stroke="#E0D3E7" strokeWidth="3.5" />)}
            {[...roads, ...surroundingRoads].map((road) => <Path key={road} d={road} stroke="#FFFDF8" strokeWidth="2" />)}
            <Path d="M-12 191 C59 207 68 159 132 153 S220 148 247 106 S302 50 398 39" stroke="#FFFCF8" strokeWidth="6" />
          </G>
        </Svg>
        <AmbientBreath duration={6400} minOpacity={0.32} maxOpacity={0.72}>
          <Svg width="100%" height="100%" aria-hidden>
            <Defs>
              <RadialGradient id="halo-ambient-glow" cx="68%" cy="46%" r="58%">
                <Stop offset="0%" stopColor={mapGlow} stopOpacity={0.9} />
                <Stop offset="100%" stopColor={mapBase} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#halo-ambient-glow)" />
          </Svg>
        </AmbientBreath>
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" aria-hidden>
          <Defs>
            <LinearGradient id="halo-map-fade" x1="0%" y1="0%" x2="0%" y2="100%">
              <Stop offset="0%" stopColor={seasonal.paper} stopOpacity={1} />
              <Stop offset="28%" stopColor={seasonal.paper} stopOpacity={0.68} />
              <Stop offset="53%" stopColor={seasonal.paper} stopOpacity={0} />
              <Stop offset="100%" stopColor={seasonal.paper} stopOpacity={0.14} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#halo-map-fade)" />
        </Svg>
        {seasonal.isChristmas ? <FestiveSnow dense /> : null}
      </View>
      <View style={styles.heading}>{children}</View>
      <View style={styles.routeStage} accessibilityRole={label ? 'image' : undefined} accessibilityLabel={label ? `Route illustration: ${label}` : undefined}
        onLayout={({ nativeEvent: { layout: stage } }) => setMapCenter(stage.y + stage.height / 2)} />
      {label ? <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Svg viewBox={`0 ${drawingTop} 390 ${drawingHeight}`} width="100%" height="100%" aria-hidden>
          {seasonal.isChristmas ? (
            <Path d={route.path} fill="none" stroke={CHRISTMAS_PALETTE.gold} strokeOpacity={0.38} strokeWidth="20" strokeLinecap="round" strokeLinejoin="round" />
          ) : null}
          <Path d={route.path} fill="none" stroke="#FFFFFF" strokeWidth="10.5" strokeLinecap="round" strokeLinejoin="round" />
          <Path d={route.path} fill="none" stroke={routeInk} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
          <AnimatedPath
            d={route.path}
            fill="none"
            stroke={sheenInk}
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={`34 ${ROUTE_DASH_PERIOD}`}
            animatedProps={travelProps}
          />
          <Circle cx={fromX} cy={fromY} r={profileName ? '19' : '8'} fill={profileName ? '#FFFFFF' : routeInk} stroke={profileName ? '#E2D8EE' : '#FFFFFF'} strokeWidth={profileName ? '2' : '2.5'} />
          <G transform={`translate(${toX} ${toY})`}>
            <AnimatedCircle fill={haloInk} animatedProps={haloProps} />
            <Circle r="26" fill={haloInk} fillOpacity={0.24} />
            <Circle r="18" fill={pinInk} stroke="#FFFFFF" strokeWidth="2.2" />
            {destination?.toLowerCase() === 'home' ?
              <Path d="M-8 0 0-7 8 0H6V7H2.5V2.5H-2.5V7H-6V0Z" fill="#FFFFFF" /> : <>
                <Path d="M0 8.5C-2.5 5-6 1.5-6-2.5a6 6 0 0 1 12 0C6 1.5 2.5 5 0 8.5Z" fill="#FFFFFF" />
                <Circle cy="-2.5" r="2" fill={pinInk} />
              </>}
          </G>
        </Svg>
        {profileName ? (
          <View
            style={{
              position: 'absolute',
              left: (fromX / 390) * layout.width - 16,
              top: ((fromY - drawingTop) / drawingHeight) * layout.height - 16,
              width: 32,
              height: 32,
            }}
          >
            <View style={{ width: 32, height: 32, borderRadius: 16, overflow: 'hidden' }}>
              <Avatar name={profileName} size={32} portrait={profileAvatar ?? undefined} />
            </View>
            {seasonal.isChristmas ? (
              <FestiveSantaHat
                size={24}
                style={{ position: 'absolute', top: -13, left: 3, transform: [{ rotate: '-10deg' }] }}
              />
            ) : null}
          </View>
        ) : null}
      </View> : null}
      <View style={styles.controls}>
        {controls}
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
  const seasonal = useSeasonalTheme();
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
  const routeInk = seasonal.isChristmas ? seasonal.accent : color.violet;
  const mapBg = seasonal.useFrostMap ? CHRISTMAS_PALETTE.mapBg : '#EDE3F4';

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
            <Stop offset="0.16" stopColor={color.paper} stopOpacity={0} />
            <Stop offset="0.84" stopColor={color.paper} stopOpacity={0} />
            <Stop offset="1" stopColor={color.paper} />
          </LinearGradient>
          <LinearGradient id="sleigh-trail-glow" x1="0%" y1="100%" x2="100%" y2="0%">
            <Stop offset="0%" stopColor={CHRISTMAS_PALETTE.gold} stopOpacity={0} />
            <Stop offset="55%" stopColor={CHRISTMAS_PALETTE.gold} stopOpacity={0.28} />
            <Stop offset="100%" stopColor={CHRISTMAS_PALETTE.gold} stopOpacity={0.72} />
          </LinearGradient>
        </Defs>
        <Rect width="390" height={drawingHeight} fill={mapBg} />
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
          {seasonal.isChristmas ? (
            <Polyline points={coveredRoute} fill="none" stroke="url(#sleigh-trail-glow)" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" />
          ) : null}
          <Polyline points={coveredRoute} fill="none" stroke={routeInk} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
          {seasonal.isChristmas ? (
            <>
              <Polyline points={coveredRoute} fill="none" stroke="#FFF6D6" strokeOpacity={0.82} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="0.2 9" />
              <Circle cx={position[0] - 14} cy={position[1] + 2} r="2.2" fill={CHRISTMAS_PALETTE.gold} opacity="0.9" />
              <Circle cx={position[0] - 22} cy={position[1] + 5} r="1.5" fill="#FFF3C8" opacity="0.78" />
              <Circle cx={position[0] - 29} cy={position[1] + 3} r="1.1" fill={CHRISTMAS_PALETTE.gold} opacity="0.58" />
            </>
          ) : null}
          <Circle cx="41" cy="80" r={expanded ? 7 : 5.2} fill={expanded ? color.white : routeInk}
            stroke={expanded ? routeInk : color.white} strokeWidth="2" />
          <G transform="translate(338 20)">
            {expanded ? <Circle r="25" fill={seasonal.isChristmas ? CHRISTMAS_PALETTE.gold : '#CEC0F6'} opacity={seasonal.isChristmas ? '.32' : '.65'} /> : null}
            <Circle r={expanded ? 16 : 10} fill={expanded ? routeInk : '#EDE4F9'} stroke={expanded ? color.white : '#7657BB'} strokeWidth={expanded ? 2 : 1.2} />
            <Path d="m-5 0 5-4 5 4m-9-1v6h8v-6" fill="none" stroke={expanded ? color.white : '#553897'} strokeWidth="1.3" strokeLinecap="round" />
        </G>
        {!seasonal.isChristmas ? (
          <>
            <Circle cx={position[0]} cy={position[1]} r="12" fill="#AE96FA" opacity="0.55" />
            <Circle cx={position[0]} cy={position[1]} r="6.5" fill={color.violet} stroke={color.white} strokeWidth="2" />
          </>
        ) : null}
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
      {seasonal.isChristmas ? (
        <FestiveSleigh
          size={expanded ? 52 : 40}
          accent={routeInk}
          style={{
            position: 'absolute',
            left: (position[0] / 390) * mapWidth - (expanded ? 26 : 20),
            top: ((position[1] + routeTop) / drawingHeight) * (expanded ? height : 116) - (expanded ? 18 : 14),
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { marginHorizontal: s(-22), overflow: 'hidden' },
  heading: { paddingHorizontal: s(22), paddingTop: s(9), gap: s(3), zIndex: 1 },
  routeStage: { flexGrow: 1, minHeight: s(145) },
  controls: { paddingHorizontal: s(18), paddingBottom: s(8), zIndex: 1 },
  journeyMap: { height: s(116), marginHorizontal: s(-22), overflow: 'hidden' },
  milestones: { backgroundColor: color.lilac, padding: s(21), borderRadius: s(16), gap: s(7) },
  milestoneLabels: { alignItems: 'flex-start', justifyContent: 'space-between', flexDirection: 'row' },
});
