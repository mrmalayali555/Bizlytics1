export type PeriodMode = '7d' | '30d' | '90d' | '365d' | '730d' | '1095d' | 'all' | 'custom';

export interface PeriodFilterValue {
  mode: PeriodMode;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
}

export interface DailyLedgerRowLike {
  date: string;
  label?: string;
  weekday?: string;
  net_sales_inr: number;
  gross_profit_inr: number;
  bills_count: number;
}

export interface SlicedLedgerStats {
  dayCount: number;
  startDate: string;
  endDate: string;
  periodLabel: string;
  salesInr: number;
  profitInr: number;
  cogsInr: number;
  marginPct: number;
  billsCount: number;
  avgBillValueInr: number;
  salesVsPrevPct: number;
  profitVsPrevPct: number;
  billsVsPrevPct: number;
  aovVsPrevPct: number;
  dailySeries: Array<{
    date_or_week: string;
    label: string;
    net_sales_inr: number;
    gross_profit_inr: number;
    bills_count: number;
    weekday?: string;
  }>;
  prevDailySeries: Array<{
    date_or_week: string;
    label: string;
    net_sales_inr: number;
    gross_profit_inr: number;
    bills_count: number;
    weekday?: string;
  }>;
  weeklySeries: Array<{
    date_or_week: string;
    label: string;
    net_sales_inr: number;
    gross_profit_inr: number;
  }>;
  prevStartDate: string | null;
  prevEndDate: string | null;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatIsoShort(iso: string): string {
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return iso;
  const [, m, d] = parts;
  return `${d} ${MONTH_SHORT[(m - 1 + 12) % 12] || ''}`;
}

export function shiftIsoDate(iso: string, deltaDays: number): string {
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return iso;
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function clampIsoDate(iso: string, minDate: string, maxDate: string): string {
  if (!iso) return maxDate;
  if (minDate && iso < minDate) return minDate;
  if (maxDate && iso > maxDate) return maxDate;
  return iso;
}

export function createPeriodFilter(
  mode: PeriodMode,
  minDate = '2023-12-31',
  maxDate = '2026-12-29'
): PeriodFilterValue {
  if (mode === '1095d' || mode === 'all') {
    return { mode, startDate: minDate, endDate: maxDate };
  }
  const days =
    mode === '7d' ? 7 : mode === '90d' ? 90 : mode === '365d' ? 365 : mode === '730d' ? 730 : 30;
  const startDate = clampIsoDate(shiftIsoDate(maxDate, -(days - 1)), minDate, maxDate);
  return { mode, startDate, endDate: maxDate };
}

export function computeCustomRangeFromDays(
  days: number,
  minDate = '2023-12-31',
  maxDate = '2026-12-29'
): PeriodFilterValue {
  const clampedDays = Math.min(1095, Math.max(1, Math.round(days) || 1));
  const startDate = clampIsoDate(shiftIsoDate(maxDate, -(clampedDays - 1)), minDate, maxDate);
  return { mode: 'custom', startDate, endDate: maxDate };
}

export function getInclusiveDayCount(startDate: string, endDate: string): number {
  const a = new Date(`${startDate}T00:00:00Z`).getTime();
  const b = new Date(`${endDate}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return 1;
  return Math.max(1, Math.round((b - a) / 86_400_000) + 1);
}

/**
 * Slices a chronological daily POS ledger by any preset or custom date range,
 * computing reconciled revenue, profit, bills, AOV, prior-window comparison, and grouped bars.
 */
export function sliceDailyLedgerByPeriod(
  ledgerRows: DailyLedgerRowLike[],
  selection: PeriodFilterValue,
  trailingOcrBonusInr = 0,
  trailingOcrBills = 0
): SlicedLedgerStats {
  if (ledgerRows.length === 0) {
    return {
      dayCount: 0,
      startDate: selection.startDate,
      endDate: selection.endDate,
      periodLabel: '0D',
      salesInr: 0,
      profitInr: 0,
      cogsInr: 0,
      marginPct: 0,
      billsCount: 0,
      avgBillValueInr: 0,
      salesVsPrevPct: 0,
      profitVsPrevPct: 0,
      billsVsPrevPct: 0,
      aovVsPrevPct: 0,
      dailySeries: [],
      prevDailySeries: [],
      weeklySeries: [],
      prevStartDate: null,
      prevEndDate: null,
    };
  }

  const minDate = ledgerRows[0].date;
  const maxDate = ledgerRows[ledgerRows.length - 1].date;

  let startIdx = 0;
  let endIdx = ledgerRows.length - 1;

  if (selection.mode === 'custom') {
    const sDate = clampIsoDate(
      selection.startDate <= selection.endDate ? selection.startDate : selection.endDate,
      minDate,
      maxDate
    );
    const eDate = clampIsoDate(
      selection.startDate <= selection.endDate ? selection.endDate : selection.startDate,
      minDate,
      maxDate
    );
    const foundStart = ledgerRows.findIndex((r) => r.date >= sDate);
    startIdx = foundStart >= 0 ? foundStart : 0;
    let foundEnd = ledgerRows.length - 1;
    for (let i = ledgerRows.length - 1; i >= 0; i--) {
      if (ledgerRows[i].date <= eDate) {
        foundEnd = i;
        break;
      }
    }
    endIdx = Math.max(startIdx, foundEnd);
  } else if (
    selection.mode === '7d' ||
    selection.mode === '30d' ||
    selection.mode === '90d' ||
    selection.mode === '365d'
  ) {
    const count =
      selection.mode === '7d'
        ? 7
        : selection.mode === '90d'
        ? 90
        : selection.mode === '365d'
        ? 365
        : 30;
    startIdx = Math.max(0, ledgerRows.length - count);
    endIdx = ledgerRows.length - 1;
  }

  const windowRows = ledgerRows.slice(startIdx, endIdx + 1);
  const winLen = Math.max(1, windowRows.length);
  const prevStartIdx = Math.max(0, startIdx - winLen);
  const prevRows = startIdx > 0 ? ledgerRows.slice(prevStartIdx, startIdx) : [];

  const includesLatestDay = endIdx === ledgerRows.length - 1;
  const ocrSales = includesLatestDay ? trailingOcrBonusInr : 0;
  const ocrBills = includesLatestDay ? trailingOcrBills : 0;

  const salesInr = windowRows.reduce((s, r) => s + r.net_sales_inr, 0) + ocrSales;
  const profitInr = windowRows.reduce((s, r) => s + r.gross_profit_inr, 0) + Math.round(ocrSales * 0.22);
  const cogsInr = Math.max(0, salesInr - profitInr);
  const marginPct = salesInr > 0 ? Number(((profitInr / salesInr) * 100).toFixed(1)) : 0;
  const billsCount = windowRows.reduce((s, r) => s + r.bills_count, 0) + ocrBills;
  const avgBillValueInr = billsCount > 0 ? Math.round(salesInr / billsCount) : 0;

  const prevSales = prevRows.reduce((s, r) => s + r.net_sales_inr, 0);
  const prevProfit = prevRows.reduce((s, r) => s + r.gross_profit_inr, 0);
  const prevBills = prevRows.reduce((s, r) => s + r.bills_count, 0);
  const prevAov = prevBills > 0 ? Math.round(prevSales / prevBills) : 0;

  const salesVsPrevPct = prevSales > 0 ? Number((((salesInr - prevSales) / prevSales) * 100).toFixed(1)) : 0;
  const profitVsPrevPct = prevProfit > 0 ? Number((((profitInr - prevProfit) / prevProfit) * 100).toFixed(1)) : 0;
  const billsVsPrevPct = prevBills > 0 ? Number((((billsCount - prevBills) / prevBills) * 100).toFixed(1)) : 0;
  const aovVsPrevPct = prevAov > 0 ? Number((((avgBillValueInr - prevAov) / prevAov) * 100).toFixed(1)) : 0;

  const dailySeries = windowRows.map((d, idx) => {
    const isLast = includesLatestDay && idx === windowRows.length - 1;
    return {
      date_or_week: d.date,
      label: d.label || formatIsoShort(d.date),
      weekday: d.weekday,
      net_sales_inr: d.net_sales_inr + (isLast ? ocrSales : 0),
      gross_profit_inr: d.gross_profit_inr + (isLast ? Math.round(ocrSales * 0.22) : 0),
      bills_count: d.bills_count + (isLast ? ocrBills : 0),
    };
  });

  const prevDailySeries = prevRows.map((d) => ({
    date_or_week: d.date,
    label: d.label || formatIsoShort(d.date),
    weekday: d.weekday,
    net_sales_inr: d.net_sales_inr,
    gross_profit_inr: d.gross_profit_inr,
    bills_count: d.bills_count,
  }));

  // Build grouped bars cleanly (monthly if > 150 days, otherwise weekly chunks of <= 7 days)
  const weeklySeries: Array<{ date_or_week: string; label: string; net_sales_inr: number; gross_profit_inr: number }> = [];
  if (dailySeries.length > 150) {
    const byMonth = new Map<string, { sales: number; profit: number }>();
    for (const d of dailySeries) {
      const mKey = d.date_or_week.slice(0, 7);
      const cur = byMonth.get(mKey) || { sales: 0, profit: 0 };
      cur.sales += d.net_sales_inr;
      cur.profit += d.gross_profit_inr;
      byMonth.set(mKey, cur);
    }
    Array.from(byMonth.entries()).forEach(([mKey, val]) => {
      const monthIdx = Number(mKey.slice(5, 7)) - 1;
      weeklySeries.push({
        date_or_week: mKey,
        label: `${MONTH_SHORT[monthIdx] || mKey} ${mKey.slice(2, 4)}`,
        net_sales_inr: val.sales,
        gross_profit_inr: val.profit,
      });
    });
  } else {
    const bucketSize = dailySeries.length <= 14 ? 2 : 7;
    for (let i = 0; i < dailySeries.length; i += bucketSize) {
      const chunk = dailySeries.slice(i, i + bucketSize);
      const idx = weeklySeries.length + 1;
      weeklySeries.push({
        date_or_week: chunk[0].date_or_week,
        label:
          chunk.length === 1
            ? chunk[0].label
            : `W${idx} (${chunk[0].label.split(' ')[0]}–${chunk[chunk.length - 1].label})`,
        net_sales_inr: chunk.reduce((s, c) => s + c.net_sales_inr, 0),
        gross_profit_inr: chunk.reduce((s, c) => s + c.gross_profit_inr, 0),
      });
    }
  }

  const startDate = windowRows[0].date;
  const endDate = windowRows[windowRows.length - 1].date;
  const periodLabel =
    selection.mode === '1095d'
      ? '3Y'
      : selection.mode === '730d'
      ? '2Y'
      : selection.mode === '365d'
      ? '1Y'
      : selection.mode === 'all'
      ? '3Y (All)'
      : selection.mode === 'custom'
      ? `${winLen}D (${formatIsoShort(startDate)}–${formatIsoShort(endDate)})`
      : selection.mode.toUpperCase();

  return {
    dayCount: winLen,
    startDate,
    endDate,
    periodLabel,
    salesInr,
    profitInr,
    cogsInr,
    marginPct,
    billsCount,
    avgBillValueInr,
    salesVsPrevPct,
    profitVsPrevPct,
    billsVsPrevPct,
    aovVsPrevPct,
    dailySeries,
    prevDailySeries,
    weeklySeries,
    prevStartDate: prevRows[0]?.date || null,
    prevEndDate: prevRows[prevRows.length - 1]?.date || null,
  };
}
