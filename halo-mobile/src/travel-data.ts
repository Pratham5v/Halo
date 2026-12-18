export type TravelNearbyCategory = 'all' | 'fuel' | 'food' | 'rest';

export type TravelPlace = {
  id: string;
  name: string;
  category: Exclude<TravelNearbyCategory, 'all'>;
  subtitle: string;
  address: string;
  distanceLabel: string;
  detourLabel: string;
  markerX: number;
  markerY: number;
  phone?: string;
};

export type TravelStop = {
  id: string;
  title: string;
  eyebrow: string;
  statusLine: string;
  etaLabel: string;
  departedAt: string;
  arrivedAt: string;
  durationLabel: string;
  mapLabel: string;
};

export const jaipurTripSeed = {
  id: 'jaipur-trip-01',
  modeTag: 'TRAVEL · JAIPUR',
  disruptionTag: 'TRAVEL · NH-48',
  routeLabelFrom: 'Gurugram',
  routeLabelTo: 'Jaipur',
  originSubtitle: 'Starting point',
  destinationSubtitle: 'About 4 hr 35 min',
  leavingLabel: 'Fri, 18 Dec · 8:00 AM',
  returningLabel: 'Mon, 21 Dec',
  dayPill: 'Day 1 in Jaipur',
  stopsPlannedLabel: '3 stops planned',
  updatedLabel: 'Route saved · updated 10:12 AM',
  weatherLabel: '☀ 28°',
  dayHeadline: 'Take Jaipur slowly.',
  offlineSizeLabel: '84 MB',
  offlineSavedAt: 'Saved at 8:04 AM · 84 MB',
  stayName: 'Hotel Pearl Palace',
  stayAddress: 'Hathroi Fort, Hari Kishan Sangal Marg, Jaipur',
  sharedNames: ['Riya', 'Dev'] as const,
  stops: [
    {
      id: 'hawa-mahal',
      title: 'Hawa Mahal',
      eyebrow: 'NEXT STOP · HAWA MAHAL',
      statusLine: 'Leave when you’re ready',
      etaLabel: '18 min',
      departedAt: '10:18',
      arrivedAt: '10:36',
      durationLabel: '18 min',
      mapLabel: 'HAWA MAHAL',
    },
    {
      id: 'amber-fort',
      title: 'Amber Fort',
      eyebrow: 'NEXT STOP · AMBER FORT',
      statusLine: 'Afternoon drive from Old City',
      etaLabel: '26 min',
      departedAt: '2:15',
      arrivedAt: '2:41',
      durationLabel: '26 min',
      mapLabel: 'AMBER FORT',
    },
    {
      id: 'hotel-pearl',
      title: 'Hotel Pearl Palace',
      eyebrow: 'SAFE BASE · HOTEL PEARL',
      statusLine: 'Hathroi Fort · quiet return',
      etaLabel: '14 min',
      departedAt: '8:16',
      arrivedAt: '8:30',
      durationLabel: '14 min',
      mapLabel: 'HOTEL PEARL',
    },
  ] satisfies TravelStop[],
  disruption: {
    title: 'Fuel is running low.',
    subtitle: 'Let’s find a good stop without losing your route.',
    bannerTitle: 'You’re still on NH-48',
    bannerDetail: 'Searching ahead along your route',
    routeBadge: 'ALONG YOUR ROUTE',
    mapOriginLabel: 'NH-48 · UDAIPUR',
    mapAheadLabel: '1.4 km ahead',
    stopName: 'Fuel stop',
    distanceBadge: '1.4 km ahead',
    metaLeft: 'NH-48',
    metaRight: 'HPCL Pump · Open 24 hours',
    detourNote: 'About 4 min off your route',
    address: 'HPCL Highway Fuel Station, NH-48 South, Jaipur Corridor',
  },
  nearbyPlaces: [
    {
      id: 'fuel-nh48',
      name: 'Fuel stop',
      category: 'fuel',
      subtitle: '1.4 km ahead · +4 min',
      address: 'HPCL Highway Fuel Station, NH-48 South, Jaipur',
      distanceLabel: '1.4 km ahead',
      detourLabel: '+4 min',
      markerX: 245,
      markerY: 53,
      phone: '1033',
    },
    {
      id: 'cafe-mi-road',
      name: 'Roadside café',
      category: 'food',
      subtitle: '2.1 km ahead · Food',
      address: 'Tapri Central, MI Road, C-Scheme, Jaipur',
      distanceLabel: '2.1 km ahead',
      detourLabel: 'Food',
      markerX: 286,
      markerY: 116,
    },
    {
      id: 'rest-shahpura',
      name: 'Highway rest stop',
      category: 'rest',
      subtitle: '3.2 km ahead · Rest & washrooms',
      address: 'RTDC Midway, Ajmeri Gate Approach, Jaipur',
      distanceLabel: '3.2 km ahead',
      detourLabel: 'Rest',
      markerX: 89,
      markerY: 76,
    },
    {
      id: 'sms-hospital',
      name: 'SMS Hospital Emergency',
      category: 'rest',
      subtitle: '3.8 km away · Open 24 hours',
      address: 'Jawahar Lal Nehru Marg, Jaipur, Rajasthan 302004',
      distanceLabel: '3.8 km away',
      detourLabel: '24h care',
      markerX: 116,
      markerY: 152,
      phone: '+911412560291',
    },
  ] satisfies TravelPlace[],
  offlineItems: [
    {
      id: 'area-map',
      icon: 'book-outline' as const,
      title: 'Area map',
      detail: 'Jaipur and your saved stops',
      status: 'Saved',
    },
    {
      id: 'stay-details',
      icon: 'home-outline' as const,
      title: 'Stay details',
      detail: 'Hotel address and directions',
      status: 'Saved',
    },
    {
      id: 'help-contacts',
      icon: 'call-outline' as const,
      title: 'Help contacts',
      detail: 'Numbers and local guidance',
      status: 'Saved',
    },
  ],
};
