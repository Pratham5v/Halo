export type Category = 'police' | 'hospital' | 'public_place';

export type NearbyPlace = {
  id: string;
  name: string;
  category: Category;
  address: string;
  phone: string;
  distanceKm: number;
  hours: string;
  marker: [number, number];
};

// Approximate driving distances from Vatika Business Park in Sector 49.
export const gurgaonPlaces: NearbyPlace[] = [
  {
    id: 'police', name: 'DLF Sector 29 Police Station', category: 'police',
    address: 'Near Fire Brigade Station, Sector 29, Gurugram, Haryana 122002',
    phone: '+911242396700', distanceKm: 10.3, hours: 'Open 24 hours', marker: [0.31, 80],
  },
  {
    id: 'hospital', name: 'Fortis Memorial Research Institute', category: 'hospital',
    address: 'Opposite HUDA City Centre, Sector 44, Gurugram, Haryana 122002',
    phone: '+911247162200', distanceKm: 9.4, hours: '24-hour emergency care', marker: [0.42, 121],
  },
  {
    id: 'cyberhub', name: 'DLF CyberHub', category: 'public_place',
    address: 'Building 10C, DLF Cyber City, Phase 2, Gurugram, Haryana 122002',
    phone: '+919599400502', distanceKm: 15.5, hours: '8 AM–4 AM', marker: [0.71, 15],
  },
];

