import inventoryData from '@mock-data/inventory-overview.json';
import customersBaseJson from '@mock-data/customers-intelligence.json';
import annualData from '@mock-data/annual-analytics-365d.json';
import type {
  CustomerBillLineItem,
  CustomerCadenceStatus,
  CustomerCampaignStage,
  CustomerIntelligenceResponse,
  CustomerPurchaseBill,
  CustomerPurchasedItem,
  HighValueCustomer,
} from '@contracts/types';

const STORAGE_KEY = 'bizlytics_live_customers_v2';
const SOURCE_FLAG_KEY = 'bizlytics_live_customers_is_random_v2';
const TODAY_REF = annualData.date_range.end; // Derived dynamically from dataset date range

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

function parseUtcDate(iso: string): Date {
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`);
}

function formatIsoDate(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

function addDays(iso: string, delta: number): string {
  const dt = parseUtcDate(iso);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return formatIsoDate(dt);
}

function diffDays(laterIso: string, earlierIso: string): number {
  const ms = parseUtcDate(laterIso).getTime() - parseUtcDate(earlierIso).getTime();
  return Math.max(0, Math.round(ms / (24 * 60 * 60 * 1000)));
}

function weekdayName(iso: string): string {
  return WEEKDAYS[parseUtcDate(iso).getUTCDay()] || 'Sunday';
}

function nextOccurrenceOfWeekday(fromIso: string, targetWeekday: string): string {
  const targetIdx = WEEKDAYS.indexOf(targetWeekday as (typeof WEEKDAYS)[number]);
  if (targetIdx < 0) return addDays(fromIso, 7);
  const start = parseUtcDate(fromIso);
  for (let i = 1; i <= 7; i++) {
    const candidate = new Date(start.getTime());
    candidate.setUTCDate(candidate.getUTCDate() + i);
    if (candidate.getUTCDay() === targetIdx) {
      return formatIsoDate(candidate);
    }
  }
  return addDays(fromIso, 7);
}

/**
 * Finds SKU catalog item cleanly from inventory mock data to guarantee grounded prices/categories.
 */
function findProductMeta(nameOrId: string) {
  const lower = nameOrId.toLowerCase();
  const match =
    inventoryData.items.find((i) => i.product_id === nameOrId || i.name.toLowerCase() === lower) ||
    inventoryData.items.find((i) => i.name.toLowerCase().includes(lower.split('(')[0].trim()));
  return (
    match || {
      product_id: 'PRD-001',
      name: nameOrId,
      category: 'Rice, Flour & Staples',
      selling_price_inr: 240,
    }
  );
}

function firstNameToken(fullName: string): string {
  return fullName
    .split(/\s+/)[0]
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 7);
}

/**
 * Mathematically derives customer behavioral analytics, preferred weekday, gap, top products,
 * Saturday -> Sunday / Next Saturday cadence stage, and personalized coupon from bill history.
 */
export function deriveCustomerBehavior(
  base: HighValueCustomer,
  referenceDate = TODAY_REF
): HighValueCustomer {
  const history = [...(base.purchase_history || [])].sort((a, b) => a.date.localeCompare(b.date));
  if (history.length === 0) {
    return base;
  }

  const weekdayCounts: Record<string, number> = {};
  const itemAgg = new Map<
    string,
    { product_id: string; name: string; category: string; total_qty: number; total_spend_inr: number; buy_count: number; last_bought_date: string }
  >();
  const catSpend = new Map<string, number>();

  let totalSpend = 0;
  for (const bill of history) {
    const wd = bill.weekday || weekdayName(bill.date);
    weekdayCounts[wd] = (weekdayCounts[wd] || 0) + 1;
    totalSpend += bill.total_inr;

    for (const line of bill.items) {
      const meta = findProductMeta(line.name);
      const cur = itemAgg.get(line.name) || {
        product_id: meta.product_id,
        name: line.name,
        category: meta.category,
        total_qty: 0,
        total_spend_inr: 0,
        buy_count: 0,
        last_bought_date: bill.date,
      };
      cur.total_qty = Number((cur.total_qty + line.qty).toFixed(1));
      cur.total_spend_inr += line.amount_inr;
      cur.buy_count += 1;
      if (bill.date > cur.last_bought_date) cur.last_bought_date = bill.date;
      itemAgg.set(line.name, cur);

      catSpend.set(meta.category, (catSpend.get(meta.category) || 0) + line.amount_inr);
    }
  }

  // Preferred shopping weekday & concentration share
  const sortedDays = Object.entries(weekdayCounts).sort((a, b) => b[1] - a[1]);
  const topDay = sortedDays[0]?.[0] || 'Sunday';
  const topDaySharePct = Math.round(((sortedDays[0]?.[1] || 1) / history.length) * 100);
  const preferredVisitDay = topDaySharePct >= 40 ? topDay : 'Multiple Days';

  // Average inter-visit gap across chronological bills
  let gapSum = 0;
  for (let i = 1; i < history.length; i++) {
    gapSum += Math.max(1, diffDays(history[i].date, history[i - 1].date));
  }
  const avgGapDays = history.length > 1 ? Number((gapSum / (history.length - 1)).toFixed(1)) : 7;

  const latestBill = history[history.length - 1];
  const daysSinceLast = diffDays(referenceDate, latestBill.date);
  const avgBill = Math.round(totalSpend / history.length);

  const topItems: CustomerPurchasedItem[] = Array.from(itemAgg.values())
    .sort((a, b) => b.total_spend_inr - a.total_spend_inr)
    .slice(0, 8);
  const favCat =
    Array.from(catSpend.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || base.favorite_category;
  const topAnchorName = topItems[0]?.name.split('(')[0].trim() || favCat;
  const secondItemName = topItems[1]?.name.split('(')[0].trim() || 'Daily Essentials';

  // Determine cadence status & Saturday -> Sunday / Next Saturday campaign rules
  let cadenceStatus: CustomerCadenceStatus = 'active_regular';
  let campaignStage: CustomerCampaignStage = base.whatsapp_campaign_stage === 'sent' ? 'sent' : 'ready_saturday_send';
  let segment = base.segment;
  const token = firstNameToken(base.name);

  let couponCode = `VIP-${token}10`;
  let couponOffer = `₹60 OFF ₹600+ on ${topAnchorName}`;
  let nextExpected =
    preferredVisitDay !== 'Multiple Days'
      ? nextOccurrenceOfWeekday(referenceDate, preferredVisitDay)
      : addDays(latestBill.date, Math.max(2, Math.round(avgGapDays)));

  if (daysSinceLast >= 55) {
    cadenceStatus = 'churned_60d';
    if (campaignStage !== 'sent') campaignStage = 'churn_recovery_ready';
    segment = 'Inactive (60+ Days Away)';
    couponCode = `WIN60-${token}120`;
    couponOffer = `₹120 OFF ₹800+ on ${topAnchorName} & ${secondItemName} (Win-Back)`;
    nextExpected = addDays(referenceDate, 2);
  } else if (preferredVisitDay === 'Sunday' && daysSinceLast <= 8) {
    cadenceStatus = 'due_sunday_saturday_offer';
    if (campaignStage !== 'sent') campaignStage = 'ready_saturday_send';
    segment = 'Sunday Regular Shopper';
    couponCode = `SUN-${token}10`;
    couponOffer = `10% OFF on ${topAnchorName} & ${secondItemName} (Saturday Pre-Sunday Offer)`;
    nextExpected = nextOccurrenceOfWeekday(referenceDate, 'Sunday');
  } else if (preferredVisitDay === 'Sunday' && daysSinceLast > 8) {
    cadenceStatus = 'missed_expected_next_saturday';
    if (campaignStage !== 'sent') campaignStage = 'missed_followup_next_sat';
    segment = 'Missed Expected Sunday';
    couponCode = `NEXTSAT-${token}15`;
    couponOffer = `15% OFF / ₹85 OFF on ${topAnchorName} — Next Saturday Follow-Up`;
    nextExpected = nextOccurrenceOfWeekday(referenceDate, 'Sunday');
  } else if (avgGapDays <= 3.5 && daysSinceLast <= 6) {
    cadenceStatus = 'active_regular';
    segment = 'Daily Fresh & Dairy Shoppers';
    couponCode = `FRESH-${token}50`;
    couponOffer = `₹50 OFF on ₹450+ ${favCat}`;
  } else if (daysSinceLast > Math.max(12, avgGapDays * 2)) {
    cadenceStatus = 'missed_expected_next_saturday';
    if (campaignStage !== 'sent') campaignStage = 'missed_followup_next_sat';
    segment = 'Overdue Regular Shopper';
    couponCode = `NEXTSAT-${token}15`;
    couponOffer = `₹75 OFF on ${topAnchorName} — Send Next Saturday`;
  }

  return {
    ...base,
    segment,
    visits_90d: history.length,
    total_spend_inr: totalSpend,
    avg_bill_inr: avgBill,
    days_since_last_visit: daysSinceLast,
    favorite_category: favCat,
    preferred_visit_day: preferredVisitDay,
    preferred_day_share_pct: topDaySharePct,
    avg_gap_days: avgGapDays,
    last_visit_date: latestBill.date,
    next_expected_visit: nextExpected,
    cadence_status: cadenceStatus,
    coupon_code: couponCode,
    coupon_offer_text: couponOffer,
    whatsapp_campaign_stage: campaignStage,
    top_items_purchased: topItems,
    purchase_history: [...history].reverse(), // Most recent first for UI
  };
}

function makeBill(
  billId: string,
  date: string,
  lineSpecs: Array<{ name: string; qty: number; price: number }>,
  discountInr = 0
): CustomerPurchaseBill {
  const items: CustomerBillLineItem[] = lineSpecs.map((l) => ({
    name: l.name,
    qty: l.qty,
    amount_inr: Math.round(l.qty * l.price),
  }));
  const rawTotal = items.reduce((s, i) => s + i.amount_inr, 0);
  return {
    bill_id: billId,
    date,
    weekday: weekdayName(date),
    total_inr: Math.max(50, rawTotal - discountInr),
    discount_inr: discountInr,
    items,
  };
}

/**
 * Generates realistic multi-bill history anchored around a weekday rhythm or gap.
 */
function buildSyntheticBills(
  idPrefix: string,
  anchorDates: string[],
  baskets: Array<Array<{ name: string; qty: number; price: number }>>,
  discounts?: number[]
): CustomerPurchaseBill[] {
  return anchorDates.map((d, idx) =>
    makeBill(`${idPrefix}-B${idx + 1}`, d, baskets[idx % baskets.length], discounts?.[idx] ?? 0)
  );
}

/**
 * Builds rich, realistic initial customer cohorts matching all 4 key supermarket scenarios.
 */
export function buildDefaultEnrichedCustomers(): HighValueCustomer[] {
  const rawSpecs: HighValueCustomer[] = [
    {
      customer_id: 'CUST-101',
      name: 'Lakshmi Nair',
      phone_e164: '+919847022110',
      segment: 'Regular Weekly Families',
      visits_90d: 12,
      total_spend_inr: 0,
      avg_bill_inr: 0,
      days_since_last_visit: 2,
      favorite_category: 'Rice, Flour & Staples',
      purchase_history: buildSyntheticBills(
        'LN',
        [
          '2026-10-11', '2026-10-18', '2026-10-25', '2026-11-01',
          '2026-11-08', '2026-11-15', '2026-11-22', '2026-11-29',
          '2026-12-06', '2026-12-13', '2026-12-20', '2026-12-27', // Every Sunday right up to Dec 27 (2d ago)
        ],
        [
          [
            { name: 'Palakkad Matta Rice (5 kg)', qty: 1, price: 335 },
            { name: 'Kera Cold-Pressed Coconut Oil (1 L)', qty: 2, price: 245 },
            { name: 'Milma Rich Milk (500 ml)', qty: 4, price: 28 },
            { name: 'Nendran Banana Raw (1 kg)', qty: 2, price: 72 },
          ],
          [
            { name: 'Whole Wheat Chakki Atta (5 kg)', qty: 1, price: 235 },
            { name: 'Kera Cold-Pressed Coconut Oil (1 L)', qty: 1, price: 245 },
            { name: 'Kannan Devan Strong Tea Dust (250 g)', qty: 2, price: 118 },
            { name: 'Idli & Dosa Fresh Batter (1 kg)', qty: 2, price: 78 },
          ],
        ],
        [0, 20, 0, 25, 0, 30, 0, 0, 20, 0, 25, 0]
      ),
    },
    {
      customer_id: 'CUST-107',
      name: 'Arjun Menon',
      phone_e164: '+919847088776',
      segment: 'Sunday Regular Shopper',
      visits_90d: 10,
      total_spend_inr: 0,
      avg_bill_inr: 0,
      days_since_last_visit: 2,
      favorite_category: 'Beverages',
      purchase_history: buildSyntheticBills(
        'AM',
        [
          '2026-10-25', '2026-11-01', '2026-11-08', '2026-11-15',
          '2026-11-22', '2026-11-29', '2026-12-06', '2026-12-13',
          '2026-12-20', '2026-12-27',
        ],
        [
          [
            { name: 'Kannan Devan Strong Tea Dust (250 g)', qty: 2, price: 118 },
            { name: 'Crystal Cane Sugar (1 kg)', qty: 2, price: 54 },
            { name: 'Whole Wheat Sandwich Bread (400 g)', qty: 2, price: 52 },
            { name: 'Milma Rich Milk (500 ml)', qty: 4, price: 28 },
          ],
          [
            { name: 'Jaya White Rice (10 kg)', qty: 1, price: 570 },
            { name: 'Kera Cold-Pressed Coconut Oil (1 L)', qty: 1, price: 245 },
            { name: 'Fresh Grated Coconut Pack (250 g)', qty: 2, price: 48 },
          ],
        ],
        [0, 0, 15, 0, 0, 25, 0, 0, 20, 0]
      ),
    },
    {
      customer_id: 'CUST-108',
      name: 'Vikram Nair',
      phone_e164: '+919847099887',
      segment: 'Missed Expected Sunday',
      visits_90d: 9,
      total_spend_inr: 0,
      avg_bill_inr: 0,
      days_since_last_visit: 16,
      favorite_category: 'Fruits & Vegetables',
      purchase_history: buildSyntheticBills(
        'VN',
        [
          '2026-10-11', '2026-10-18', '2026-10-25', '2026-11-01',
          '2026-11-08', '2026-11-22', '2026-11-29', '2026-12-06',
          '2026-12-13', // Came Sundays, missed Dec 20 and Dec 27 Sundays -> 16d ago!
        ],
        [
          [
            { name: 'Nendran Banana Raw (1 kg)', qty: 2, price: 72 },
            { name: 'Country Tomato Fresh (1 kg)', qty: 2, price: 48 },
            { name: 'Milma Rich Milk (500 ml)', qty: 6, price: 28 },
            { name: 'Idli & Dosa Fresh Batter (1 kg)', qty: 2, price: 78 },
          ],
          [
            { name: 'Palakkad Matta Rice (5 kg)', qty: 1, price: 335 },
            { name: 'Nendran Banana Raw (1 kg)', qty: 2, price: 72 },
            { name: 'Milma Fresh Paneer (200 g)', qty: 2, price: 96 },
          ],
        ],
        [25, 20, 0, 30, 0, 20, 0, 0, 0]
      ),
    },
    {
      customer_id: 'CUST-103',
      name: 'Fathima Beevi',
      phone_e164: '+919847044332',
      segment: 'Missed Expected Sunday',
      visits_90d: 10,
      total_spend_inr: 0,
      avg_bill_inr: 0,
      days_since_last_visit: 9,
      favorite_category: 'Fruits & Vegetables',
      purchase_history: buildSyntheticBills(
        'FB',
        [
          '2026-10-18', '2026-10-25', '2026-11-01', '2026-11-08',
          '2026-11-15', '2026-11-22', '2026-11-29', '2026-12-06',
          '2026-12-13', '2026-12-20', // Sunday regular who skipped Dec 27 Sunday!
        ],
        [
          [
            { name: 'Basmati Gold Rice (5 kg)', qty: 1, price: 565 },
            { name: 'Kera Cold-Pressed Coconut Oil (1 L)', qty: 2, price: 245 },
            { name: 'Nendran Banana Raw (1 kg)', qty: 2, price: 72 },
            { name: 'Milma Rich Milk (500 ml)', qty: 4, price: 28 },
          ],
          [
            { name: 'Country Tomato Fresh (1 kg)', qty: 2, price: 48 },
            { name: 'Whole Wheat Chakki Atta (5 kg)', qty: 1, price: 235 },
            { name: 'Fresh Grated Coconut Pack (250 g)', qty: 3, price: 48 },
          ],
        ],
        [30, 0, 25, 0, 20, 0, 30, 0, 0, 0]
      ),
    },
    {
      customer_id: 'CUST-104',
      name: 'Sreekumar Pillai',
      phone_e164: '+919847055443',
      segment: 'Inactive (60+ Days Away)',
      visits_90d: 8,
      total_spend_inr: 0,
      avg_bill_inr: 0,
      days_since_last_visit: 63,
      favorite_category: 'Rice, Flour & Staples',
      purchase_history: buildSyntheticBills(
        'SP',
        [
          '2026-09-06', '2026-09-13', '2026-09-20', '2026-09-27',
          '2026-10-04', '2026-10-11', '2026-10-18',
          '2026-10-27', // Last came 63 days ago (~2 months ago!) on a Tuesday with shrunk basket!
        ],
        [
          [
            { name: 'Jaya White Rice (10 kg)', qty: 1, price: 570 },
            { name: 'Kera Cold-Pressed Coconut Oil (1 L)', qty: 2, price: 245 },
            { name: 'Whole Wheat Chakki Atta (5 kg)', qty: 1, price: 235 },
            { name: 'Kannan Devan Strong Tea Dust (250 g)', qty: 2, price: 118 },
          ],
          [
            { name: 'Palakkad Matta Rice (5 kg)', qty: 2, price: 335 },
            { name: 'Kera Cold-Pressed Coconut Oil (1 L)', qty: 2, price: 245 },
            { name: 'Crystal Cane Sugar (1 kg)', qty: 3, price: 54 },
          ],
          [
            { name: 'Jaya White Rice (10 kg)', qty: 1, price: 570 },
            { name: 'Kera Cold-Pressed Coconut Oil (1 L)', qty: 2, price: 245 },
            { name: 'Milma Fresh Paneer (200 g)', qty: 2, price: 96 },
          ],
          [
            { name: 'Jaya White Rice (10 kg)', qty: 1, price: 570 },
            { name: 'Whole Wheat Chakki Atta (5 kg)', qty: 1, price: 235 },
            { name: 'Kannan Devan Strong Tea Dust (250 g)', qty: 2, price: 118 },
          ],
          [
            { name: 'Palakkad Matta Rice (5 kg)', qty: 1, price: 335 },
            { name: 'Kera Cold-Pressed Coconut Oil (1 L)', qty: 2, price: 245 },
          ],
          [
            { name: 'Jaya White Rice (10 kg)', qty: 1, price: 570 },
            { name: 'Kera Cold-Pressed Coconut Oil (1 L)', qty: 1, price: 245 },
          ],
          [
            { name: 'Whole Wheat Chakki Atta (5 kg)', qty: 1, price: 235 },
            { name: 'Crystal Cane Sugar (1 kg)', qty: 2, price: 54 },
          ],
          // Final shrunken emergency visit on 2026-10-27 without staples/oil (signal of switch to competitor!)
          [
            { name: 'Whole Wheat Sandwich Bread (400 g)', qty: 1, price: 52 },
            { name: 'Milma Rich Milk (500 ml)', qty: 2, price: 28 },
          ],
        ],
        [60, 50, 45, 40, 20, 0, 0, 0] // Discounts disappeared on last 3 visits!
      ),
    },
    {
      customer_id: 'CUST-106',
      name: 'Joseph Mathew',
      phone_e164: '+919847077665',
      segment: 'Inactive (60+ Days Away)',
      visits_90d: 7,
      total_spend_inr: 0,
      avg_bill_inr: 0,
      days_since_last_visit: 68,
      favorite_category: 'Household Essentials',
      purchase_history: buildSyntheticBills(
        'JM',
        [
          '2026-09-05', '2026-09-12', '2026-09-19', '2026-09-26',
          '2026-10-03', '2026-10-10', '2026-10-22', // Last visit 68 days ago
        ],
        [
          [
            { name: 'Jaya White Rice (10 kg)', qty: 1, price: 570 },
            { name: 'Surf Excel Matic Liquid (1 L)', qty: 1, price: 235 },
            { name: 'Vim Dishwash Gel Lemon (750 ml)', qty: 1, price: 165 },
            { name: 'Kera Cold-Pressed Coconut Oil (1 L)', qty: 1, price: 245 },
          ],
          [
            { name: 'Surf Excel Matic Liquid (1 L)', qty: 2, price: 235 },
            { name: 'Palakkad Matta Rice (5 kg)', qty: 1, price: 335 },
            { name: 'Milma Rich Milk (500 ml)', qty: 4, price: 28 },
          ],
          [
            { name: 'Vim Dishwash Gel Lemon (750 ml)', qty: 2, price: 165 },
            { name: 'Crystal Cane Sugar (1 kg)', qty: 2, price: 54 },
            { name: 'Whole Wheat Chakki Atta (5 kg)', qty: 1, price: 235 },
          ],
        ],
        [40, 30, 30, 20, 0, 0, 0]
      ),
    },
    {
      customer_id: 'CUST-102',
      name: 'Thomas Kurian',
      phone_e164: '+919847033221',
      segment: 'Regular Weekly Families',
      visits_90d: 10,
      total_spend_inr: 0,
      avg_bill_inr: 0,
      days_since_last_visit: 3,
      favorite_category: 'Milk & Dairy Products',
      purchase_history: buildSyntheticBills(
        'TK',
        [
          '2026-10-24', '2026-10-31', '2026-11-07', '2026-11-14',
          '2026-11-21', '2026-11-28', '2026-12-05', '2026-12-12',
          '2026-12-19', '2026-12-26', // Saturday shopper
        ],
        [
          [
            { name: 'Milma Rich Milk (500 ml)', qty: 6, price: 28 },
            { name: 'Milma Fresh Paneer (200 g)', qty: 2, price: 96 },
            { name: 'Whole Wheat Sandwich Bread (400 g)', qty: 2, price: 52 },
            { name: 'Kera Cold-Pressed Coconut Oil (1 L)', qty: 1, price: 245 },
          ],
        ]
      ),
    },
    {
      customer_id: 'CUST-105',
      name: 'Meera Menon',
      phone_e164: '+919847066554',
      segment: 'Daily Fresh & Dairy Shoppers',
      visits_90d: 15,
      total_spend_inr: 0,
      avg_bill_inr: 0,
      days_since_last_visit: 1,
      favorite_category: 'Milk & Dairy Products',
      purchase_history: buildSyntheticBills(
        'MM',
        [
          '2026-11-28', '2026-11-30', '2026-12-03', '2026-12-05', '2026-12-08',
          '2026-12-10', '2026-12-13', '2026-12-15', '2026-12-18', '2026-12-20',
          '2026-12-22', '2026-12-24', '2026-12-26', '2026-12-27', '2026-12-28',
        ],
        [
          [
            { name: 'Milma Rich Milk (500 ml)', qty: 3, price: 28 },
            { name: 'Whole Wheat Sandwich Bread (400 g)', qty: 1, price: 52 },
            { name: 'Nendran Banana Raw (1 kg)', qty: 1, price: 72 },
          ],
          [
            { name: 'Idli & Dosa Fresh Batter (1 kg)', qty: 1, price: 78 },
            { name: 'Fresh Grated Coconut Pack (250 g)', qty: 1, price: 48 },
            { name: 'Milma Rich Milk (500 ml)', qty: 2, price: 28 },
          ],
        ]
      ),
    },
  ];

  return rawSpecs.map((c) => deriveCustomerBehavior(c));
}

const RANDOM_FIRST_NAMES = [
  'Anjali', 'Deepak', 'Kavitha', 'Ramesh', 'Nandini', 'Harish', 'Shalini',
  'Prakash', 'Bindu', 'Gokul', 'Divya', 'Santhosh', 'Reshma', 'Manoj', 'Preethi', 'Rahul',
];
const RANDOM_LAST_NAMES = [
  'Nair', 'Menon', 'Panicker', 'Kurian', 'Varma', 'Pillai', 'Joseph', 'Namboothiri', 'Krishnan', 'Rajan',
];

const randInt = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;
const pickOne = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];

/**
 * Generates one randomized supermarket customer with realistic purchase bills anchored to a specific behavioral archetype.
 */
export function buildRandomCustomer(
  archetype?: 'due_sunday' | 'missed_sunday' | 'churned_60d' | 'daily_fresh'
): HighValueCustomer {
  const mode =
    archetype ||
    pickOne(['due_sunday', 'missed_sunday', 'churned_60d', 'daily_fresh'] as const);
  const fullName = `${pickOne(RANDOM_FIRST_NAMES)} ${pickOne(RANDOM_LAST_NAMES)}`;
  const phone = `+919847${randInt(100000, 999999)}`;
  const id = `CUST-R${randInt(200, 999)}`;

  // Sample 5 preferred SKUs from real store inventory
  const healthyPool = inventoryData.items.filter((i) => i.selling_price_inr > 25 && i.status !== 'dead_stock');
  const pool = healthyPool.length >= 8 ? healthyPool : inventoryData.items;
  const prefSkus = Array.from({ length: 5 }, () => pickOne(pool));

  let dates: string[] = [];
  if (mode === 'due_sunday') {
    // Regularly visits on Sundays; last came Sunday 2026-12-27 -> expected upcoming Sunday!
    const numWeeks = randInt(6, 10);
    for (let w = numWeeks - 1; w >= 0; w--) {
      dates.push(addDays('2026-12-27', -(w * 7)));
    }
  } else if (mode === 'missed_sunday') {
    // Sunday regular who missed Dec 27 (and maybe Dec 20) -> escalated for Next Saturday!
    const skipWeeks = randInt(1, 2);
    const lastSeenSun = addDays('2026-12-27', -(skipWeeks * 7));
    const numWeeks = randInt(6, 9);
    for (let w = numWeeks - 1; w >= 0; w--) {
      dates.push(addDays(lastSeenSun, -(w * 7)));
    }
  } else if (mode === 'churned_60d') {
    // Last visited 58–74 days ago (~2 months ago!)
    const lastAgo = randInt(58, 74);
    const lastDate = addDays(TODAY_REF, -lastAgo);
    const count = randInt(5, 8);
    for (let i = count - 1; i >= 0; i--) {
      dates.push(addDays(lastDate, -(i * randInt(6, 9))));
    }
    dates.sort();
  } else {
    // Daily / every 2–3 days shopper
    const count = randInt(10, 14);
    for (let i = count - 1; i >= 0; i--) {
      dates.push(addDays(TODAY_REF, -(i * 2 + randInt(0, 1))));
    }
    dates = Array.from(new Set(dates)).sort();
  }

  const history: CustomerPurchaseBill[] = dates.map((dt, idx) => {
    const isLastChurnedShrink = mode === 'churned_60d' && idx === dates.length - 1;
    const itemCount = isLastChurnedShrink ? 2 : randInt(3, 4);
    const picked = prefSkus.slice(0, itemCount).map((p) => ({
      name: p.name,
      qty: randInt(1, 3),
      price: p.selling_price_inr,
    }));
    const discount = isLastChurnedShrink ? 0 : idx < dates.length - 2 ? pickOne([0, 15, 25, 40]) : 0;
    return makeBill(`${id}-B${idx + 1}`, dt, picked, discount);
  });

  const base: HighValueCustomer = {
    customer_id: id,
    name: fullName,
    phone_e164: phone,
    segment: 'Regular Weekly Families',
    visits_90d: history.length,
    total_spend_inr: 0,
    avg_bill_inr: 0,
    days_since_last_visit: 0,
    favorite_category: prefSkus[0]?.category || 'Rice, Flour & Staples',
    purchase_history: history,
  };

  return deriveCustomerBehavior(base);
}

/**
 * Generates a full randomized supermarket customer cohort across Sunday regulars,
 * missed-Sunday follow-ups, 2-month churned shoppers, and daily dairy visitors.
 */
export function generateRandomCustomersCohort(count = 8): HighValueCustomer[] {
  const archetypes: Array<'due_sunday' | 'missed_sunday' | 'churned_60d' | 'daily_fresh'> = [
    'due_sunday',
    'due_sunday',
    'missed_sunday',
    'missed_sunday',
    'churned_60d',
    'churned_60d',
    'daily_fresh',
    'due_sunday',
  ];
  const cohort: HighValueCustomer[] = [];
  for (let i = 0; i < count; i++) {
    cohort.push(buildRandomCustomer(archetypes[i % archetypes.length]));
  }
  saveLiveCustomers(cohort, true);
  return cohort;
}

export function getLiveCustomers(): HighValueCustomer[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as HighValueCustomer[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((c) => deriveCustomerBehavior(c));
      }
    }
  } catch {
    // ignore storage errors
  }
  return buildDefaultEnrichedCustomers();
}

export function isUsingRandomCustomerCohort(): boolean {
  try {
    return localStorage.getItem(SOURCE_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveLiveCustomers(customers: HighValueCustomer[], isRandom = false): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(customers));
    localStorage.setItem(SOURCE_FLAG_KEY, isRandom ? '1' : '0');
  } catch {
    // ignore
  }
}

export function resetLiveCustomers(): HighValueCustomer[] {
  const seeded = buildDefaultEnrichedCustomers();
  saveLiveCustomers(seeded, false);
  return seeded;
}

/**
 * Builds the complete CustomerIntelligenceResponse from current live customers (seeded or random).
 */
export function buildLiveCustomerIntelligenceResponse(): CustomerIntelligenceResponse {
  const customers = getLiveCustomers();
  const base = JSON.parse(JSON.stringify(customersBaseJson)) as CustomerIntelligenceResponse;

  const dueSundayCount = customers.filter((c) => c.cadence_status === 'due_sunday_saturday_offer').length;
  const missedCount = customers.filter((c) => c.cadence_status === 'missed_expected_next_saturday').length;
  const churnedCount = customers.filter((c) => c.cadence_status === 'churned_60d').length;
  const totalRev = customers.reduce((s, c) => s + c.total_spend_inr, 0);
  const avgBill = customers.length ? Math.round(customers.reduce((s, c) => s + c.avg_bill_inr, 0) / customers.length) : 0;

  const isRandom = isUsingRandomCustomerCohort();
  base.high_value_customers = customers;
  base.summary = {
    total_identified_customers: isRandom ? customers.length * 42 : base.summary.total_identified_customers,
    repeat_customers: isRandom ? (customers.length - churnedCount) * 34 : base.summary.repeat_customers,
    new_customers: isRandom ? randInt(12, 28) : base.summary.new_customers,
    inactive_customers: isRandom ? churnedCount * 18 : base.summary.inactive_customers,
    avg_purchase_frequency_30d: isRandom ? 4.4 : base.summary.avg_purchase_frequency_30d,
    avg_purchase_value_inr: isRandom ? avgBill : base.summary.avg_purchase_value_inr,
  };
  base.data_quality = {
    ...base.data_quality,
    data_source_label: isRandom
      ? `Live Randomized Supermarket Cohort (${customers.length} Shoppers · ₹${totalRev.toLocaleString('en-IN')} Tracked Spend)`
      : base.data_quality.data_source_label,
  };
  base.top_recommendation = {
    ...base.top_recommendation,
    title: `Send Saturday coupons to ${dueSundayCount} Sunday regulars & ${missedCount} missed-Sunday follow-ups`,
    observed: `${dueSundayCount} Sunday regulars due tomorrow, ${missedCount} missed expected visits scheduled for Next Saturday follow-up, and ${churnedCount} shoppers inactive 60+ days.`,
  };

  return base;
}

/**
 * Generates localized WhatsApp message containing personalized items + coupon code.
 */
export function buildCustomerWhatsAppMessage(customer: HighValueCustomer): string {
  const favItem = customer.top_items_purchased?.[0]?.name.split('(')[0].trim() || customer.favorite_category;
  const secondItem = customer.top_items_purchased?.[1]?.name.split('(')[0].trim() || 'Fresh Dairy';
  const coupon = customer.coupon_code || 'BIZ10';

  if (customer.cadence_status === 'churned_60d') {
    return `Namaskaram ${customer.name}, we missed seeing you at Malabar Fresh Mart for the past 2 months! Come pick up your favorites (${favItem} & ${secondItem}) with special Win-Back coupon ${coupon} (${customer.coupon_offer_text || '₹120 OFF'}). Valid this week!`;
  }
  if (customer.cadence_status === 'missed_expected_next_saturday') {
    return `Namaskaram ${customer.name}, we missed you last ${customer.preferred_visit_day || 'Sunday'}! Next Saturday special just for you: use code ${coupon} for ${customer.coupon_offer_text || '15% OFF'} on ${favItem} & ${secondItem}. Valid this Sunday!`;
  }
  return `Namaskaram ${customer.name}, looking forward to welcoming you this ${customer.preferred_visit_day || 'Sunday'}! Your Saturday exclusive offer on ${favItem} & ${secondItem}: show code ${coupon} (${customer.coupon_offer_text || '10% OFF'}) at billing.`;
}
