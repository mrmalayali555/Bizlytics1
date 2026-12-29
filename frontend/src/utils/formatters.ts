/**
 * Indian INR currency & IST date formatters.
 * API contract sends all currency values as integer INR rupees.
 */

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

export function formatINR(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return '₹0';
  return inrFormatter.format(Math.round(amount));
}

export function formatINRCompact(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return '₹0';
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  if (abs >= 10_000_000) {
    return `${sign}₹${(abs / 10_000_000).toFixed(2)} Cr`;
  }
  if (abs >= 100_000) {
    return `${sign}₹${(abs / 100_000).toFixed(2)} L`;
  }
  if (abs >= 1_000) {
    return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
  }
  return `${sign}₹${Math.round(abs)}`;
}

export function formatPctDelta(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1)}%`;
}

export function formatShortDate(isoDateOrTimestamp: string | null | undefined): string {
  if (!isoDateOrTimestamp) return '—';
  const dt = new Date(isoDateOrTimestamp);
  if (Number.isNaN(dt.getTime())) return isoDateOrTimestamp;
  return dt.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

export function buildWhatsAppLink(phoneDigits: string, message: string): string {
  const clean = phoneDigits.replace(/[^0-9]/g, '');
  const withCountry = clean.length === 10 ? `91${clean}` : clean;
  return `https://wa.me/${withCountry}?text=${encodeURIComponent(message)}`;
}
