import { cityKey, findCity, PAKISTAN_CITIES, PROVINCES, sameCity } from '@/lib/pakistan-cities';

test('every name and alias names one place', () => {
  const seen = new Map<string, string>();
  for (const city of PAKISTAN_CITIES) {
    for (const name of [city.name, ...(city.aliases ?? [])]) {
      const key = cityKey(name);
      expect(seen.get(key)).toBeUndefined();
      seen.set(key, city.name);
    }
  }
});

test('sorted by name, every province and territory listed', () => {
  const names = PAKISTAN_CITIES.map((city) => city.name);
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')));
  expect(new Set(PAKISTAN_CITIES.map((city) => city.province))).toEqual(new Set(PROVINCES));
  expect(PAKISTAN_CITIES.length).toBeGreaterThan(350);
});

test('the main cities are there', () => {
  for (const name of [
    'Sahiwal',
    'Lahore',
    'Karachi',
    'Islamabad',
    'Rawalpindi',
    'Faisalabad',
    'Multan',
    'Peshawar',
    'Quetta',
    'Gilgit',
    'Muzaffarabad',
    'Okara',
    'Pakpattan',
  ]) {
    expect(findCity(name)?.name).toBe(name);
  }
});

test('a city by its name or another name, case and spacing aside', () => {
  expect(findCity('  sahiwal ')?.name).toBe('Sahiwal');
  expect(findCity('DG Khan')?.name).toBe('Dera Ghazi Khan');
  expect(findCity('d.g.  khan')?.name).toBe('Dera Ghazi Khan');
  expect(findCity('Rabwah')?.name).toBe('Chenab Nagar');
  expect(findCity('Swat')?.province).toBe('Khyber Pakhtunkhwa');
  expect(findCity('Atlantis')).toBeNull();
  expect(findCity('')).toBeNull();
  expect(findCity(42)).toBeNull();
});

test('the same place by any of its names', () => {
  expect(sameCity('Sahiwal', 'SAHIWAL')).toBe(true);
  expect(sameCity('Shaheed Benazirabad', 'Nawabshah')).toBe(true);
  expect(sameCity('Okara', 'Sahiwal')).toBe(false);
  expect(sameCity(null, 'Sahiwal')).toBe(false);
});
