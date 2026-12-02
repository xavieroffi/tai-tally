// Settings you might want to change.

// New members must type this code to join. Change it, or set GROUP_CODE when starting the app.
export const GROUP_CODE = process.env.GROUP_CODE || 'MAHJONG';

// True when the public default code is in use (fine for trying it out, not for real use).
export const USING_DEFAULT_CODE = GROUP_CODE.toUpperCase() === 'MAHJONG';

// Set TRUST_PROXY (true, a number of proxies, or an address like loopback) only if the app sits behind a
// reverse proxy, so login limits see each visitor's real IP address instead of the proxy's.
// Turns the text into what Express wants: true/false, a number of proxies, or an address list as text.
export function parseTrustProxy(value) {
  const text = String(value ?? '').trim().toLowerCase();
  if (['', 'false', 'no', '0'].includes(text)) return false;
  if (['true', 'yes'].includes(text)) return true;
  if (/^\d+$/.test(text)) return Number(text);
  return text; // lowercase: Express's named ranges like loopback are case-sensitive
}
export const TRUST_PROXY = parseTrustProxy(process.env.TRUST_PROXY);

// It's an app for ten: registration closes once the group is full.
export const MAX_MEMBERS = 10;

export const PORT = Number(process.env.PORT) || 3000;

// Stake choices, as the first number in cents (50 = "50c/$1", where 1 tai = $1, or $2 from the shooter).
export const STAKES = [10, 20, 30, 50, 100, 200];
export const MAX_TAI_OPTIONS = [3, 4, 5, 6, 8, 10];

// Instant payouts every new table starts with. "units" = multiples of the second stake number ($1 at 50c/$1).
// House rules vary a lot, so each table can change these.
// Sections the payouts are grouped into on the table screen.
export const CATEGORIES = [
  { key: 'kong', label: 'Kongs' },
  { key: 'animal', label: 'Animals' },
  { key: 'flower', label: 'Flowers' },
  { key: 'other', label: 'House rules' },
];

export const DEFAULT_BONUSES = [
  { category: 'kong', name: 'Concealed kong', units: 2, one_payer: 0 },
  { category: 'kong', name: 'Exposed kong (4th tile added to a pong)', units: 1, one_payer: 0 },
  { category: 'kong', name: 'Kong off a discard (discarder pays)', units: 1, one_payer: 1 },
  { category: 'animal', name: 'Animal pair (cat + mouse, or rooster + centipede)', units: 1, one_payer: 0 },
  { category: 'animal', name: 'All 4 animals', units: 2, one_payer: 0 },
  { category: 'flower', name: 'Own flower pair (both your seat flowers)', units: 1, one_payer: 0 },
  { category: 'flower', name: 'Full flower set (4 of one colour)', units: 2, one_payer: 0 },
];
