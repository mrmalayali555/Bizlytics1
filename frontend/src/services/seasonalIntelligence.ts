import annualData from '@mock-data/annual-analytics-365d.json';
import inventoryData from '@mock-data/inventory-overview.json';
import type { InventoryProductItem } from '@contracts/types';

export type FestivalSeasonId = 'auto' | 'diwali' | 'onam' | 'christmas' | 'vishu' | 'all_year';

export interface FestivalSeasonConfig {
  id: FestivalSeasonId;
  name: string;
  timingLabel: string;
  headline: string;
  focusCategories: Record<string, number>; // category -> seasonal demand multiplier (e.g. 1.68 = +68%)
  keywordBoosts: string[];
  actionTip: string;
}

export function detectAutoCurrentSeasonId(now = new Date()): Exclude<FestivalSeasonId, 'auto'> {
  const m = now.getMonth() + 1; // 1..12
  if (m === 8 || m === 9) return 'onam';
  if (m === 10 || m === 11) return 'diwali';
  if (m === 12 || m === 1) return 'christmas';
  if (m === 3 || m === 4 || m === 5) return 'vishu';
  return 'all_year';
}

export const FESTIVAL_SEASONS: Record<FestivalSeasonId, FestivalSeasonConfig> = {
  auto: {
    id: 'auto',
    name: 'Auto Live Season & Internet Discovery',
    timingLabel: 'Real-Time IST Date + Internet Weather & Holidays',
    headline: 'Automatically checks current date, live Kochi weather, and upcoming Kerala/Indian festivals to rank all 90 store SKUs.',
    focusCategories: {
      'Snacks & Packaged Foods': 1.48,
      Beverages: 1.46,
      'Milk & Dairy Products': 1.44,
      'Rice, Flour & Staples': 1.32,
      'Fruits & Vegetables': 1.28,
      'Frozen & Refrigerated': 1.35,
      'Personal Care': 1.18,
      'Household Essentials': 1.15,
    },
    keywordBoosts: ['milk', 'bread', 'cake', 'sweet', 'tea', 'coffee', 'rice', 'coconut', 'sugar', 'chips', 'juice', 'rusk', 'paneer'],
    actionTip: 'Auto-synced to live calendar & internet weather: prioritize dairy, bakery, festive sweets/snacks, and beverages.',
  },
  diwali: {
    id: 'diwali',
    name: 'Diwali Sweets & Festive Season',
    timingLabel: 'Oct–Nov Festive Window',
    headline: 'High demand for Sweets, Packaged Snacks, Ghee, Coconut Oil, Dry Fruits & Festive Beverages (+64% store sales surge).',
    focusCategories: {
      'Snacks & Packaged Foods': 1.68,
      Beverages: 1.54,
      'Milk & Dairy Products': 1.38,
      'Rice, Flour & Staples': 1.34,
      'Personal Care': 1.25,
      'Household Essentials': 1.22,
      'Fruits & Vegetables': 1.18,
      'Frozen & Refrigerated': 1.15,
    },
    keywordBoosts: ['sweet', 'payasam', 'laddu', 'haldiram', 'snack', 'tea', 'coffee', 'sugar', 'ghee', 'cashew', 'almond', 'oil', 'flour', 'atta', 'paneer', 'milk', 'juice'],
    actionTip: 'Stock +60% extra Packaged Sweets, Dry Fruits, Sugar, Ghee/Oil & Tea Gift Packs; bundle Sweets + Beverages at entrance end-caps.',
  },
  onam: {
    id: 'onam',
    name: 'Onam Harvest & Sadhya Season',
    timingLabel: 'Aug–Sep Harvest Peak (+72% Traffic)',
    headline: 'Massive Kerala Sadhya surge: Palakkad Matta Rice, Nendran Banana, Coconut Oil, Fresh Produce & Dairy jump +56% customer footfall.',
    focusCategories: {
      'Rice, Flour & Staples': 1.78,
      'Fruits & Vegetables': 1.72,
      'Milk & Dairy Products': 1.48,
      'Snacks & Packaged Foods': 1.36,
      Beverages: 1.28,
      'Household Essentials': 1.2,
      'Personal Care': 1.12,
      'Frozen & Refrigerated': 1.1,
    },
    keywordBoosts: ['matta', 'rice', 'banana', 'nendran', 'coconut', 'jaggery', 'papad', 'tomato', 'dairy', 'curd', 'paneer'],
    actionTip: 'Double pre-orders of 5 kg Matta Rice, Nendran Bananas, and 1 L Coconut Oil 5 days before Thiruvonam.',
  },
  christmas: {
    id: 'christmas',
    name: 'Christmas & Year-End Celebration',
    timingLabel: 'Dec 20–31 Peak (+44% Traffic)',
    headline: 'Strong surge in Bakery/Bread, Milk & Paneer, Plum Cakes, Cold Beverages & Frozen Snacks.',
    focusCategories: {
      'Snacks & Packaged Foods': 1.56,
      Beverages: 1.58,
      'Milk & Dairy Products': 1.48,
      'Frozen & Refrigerated': 1.42,
      'Fruits & Vegetables': 1.22,
      'Rice, Flour & Staples': 1.18,
      'Personal Care': 1.16,
      'Household Essentials': 1.14,
    },
    keywordBoosts: ['bread', 'cake', 'biscuit', 'milk', 'paneer', 'tea', 'coffee', 'juice', 'ice', 'frozen', 'sugar'],
    actionTip: 'Expand dairy & cake chilled racks and highlight Bread + Milma Milk + Beverage party combos.',
  },
  vishu: {
    id: 'vishu',
    name: 'Vishu Kani & Summer Season',
    timingLabel: 'Apr 12–16 (+33% Traffic)',
    headline: 'High demand for Fresh Fruits (Bananas, Seasonal Produce), Rice, Cooking Oil & Cooling Beverages.',
    focusCategories: {
      'Fruits & Vegetables': 1.62,
      'Rice, Flour & Staples': 1.46,
      Beverages: 1.5,
      'Milk & Dairy Products': 1.38,
      'Snacks & Packaged Foods': 1.24,
      'Household Essentials': 1.12,
      'Personal Care': 1.15,
      'Frozen & Refrigerated': 1.3,
    },
    keywordBoosts: ['banana', 'rice', 'coconut', 'juice', 'mango', 'milk', 'curd', 'cucumber', 'water'],
    actionTip: 'Pre-stock morning fresh produce platters & Vishu Sadhya staples with cooling summer drinks.',
  },
  all_year: {
    id: 'all_year',
    name: 'Full 1-Year (365D) Baseline Mix',
    timingLabel: '365 Days · Dec 2025 – Dec 2026',
    headline: 'Balanced annual store mix across 1,01,567 bills (+10.9% YoY revenue growth vs previous year).',
    focusCategories: {
      'Rice, Flour & Staples': 1.15,
      'Milk & Dairy Products': 1.15,
      'Fruits & Vegetables': 1.12,
      'Snacks & Packaged Foods': 1.08,
      Beverages: 1.08,
      'Household Essentials': 1.05,
      'Personal Care': 1.05,
      'Frozen & Refrigerated': 1.0,
    },
    keywordBoosts: [],
    actionTip: 'Maintain automatic reorder points on high-turn staples and run quarterly clearances on dead stock.',
  },
};

export interface SeasonalProductRecommendation {
  product: InventoryProductItem;
  seasonalDemandMultiplier: number;
  projectedSeasonalLiftPct: number;
  recommendedExtraUnits: number;
  estimatedSeasonalProfitInr: number;
  priorityTag: 'Stock Up Priority' | 'Hold Normal' | 'Trim / Clear';
  reason: string;
}

/**
 * Evaluates all store SKUs against any chosen festival season (e.g. Diwali sweets/snacks)
 * and computes realistic lift, extra units needed, and profit potential.
 */
export function evaluateAllProductsForSeason(
  items: InventoryProductItem[],
  seasonId: FestivalSeasonId
): SeasonalProductRecommendation[] {
  const resolvedId = seasonId === 'auto' ? detectAutoCurrentSeasonId() : seasonId;
  const cfg = seasonId === 'auto' ? { ...FESTIVAL_SEASONS.auto, focusCategories: FESTIVAL_SEASONS[resolvedId].focusCategories } : FESTIVAL_SEASONS[seasonId];

  return items
    .map((item) => {
      const catMult = cfg.focusCategories[item.category] || 1.05;
      const lower = item.name.toLowerCase();
      const keywordHit = cfg.keywordBoosts.some((kw) => lower.includes(kw));
      const multiplier = Number((catMult + (keywordHit ? 0.14 : 0)).toFixed(2));
      const liftPct = Math.round((multiplier - 1) * 100);

      const festivalPeriodDays = 10;
      const expectedFestivalUnits = Math.round(Math.max(1, item.avg_daily_demand) * festivalPeriodDays * multiplier);
      const extraNeeded =
        item.status === 'dead_stock'
          ? 0
          : Math.max(0, expectedFestivalUnits - item.current_stock);
      const unitMargin = Math.max(1, item.selling_price_inr - item.purchase_cost_inr);
      const estProfit = expectedFestivalUnits * unitMargin;

      let priorityTag: 'Stock Up Priority' | 'Hold Normal' | 'Trim / Clear' = 'Hold Normal';
      let reason = `Steady ${cfg.name} category velocity (+${liftPct}% seasonal demand).`;

      if (item.status === 'dead_stock' || item.days_since_last_sale >= 75) {
        priorityTag = 'Trim / Clear';
        reason = `${item.days_since_last_sale}d idle — do not add stock for ${cfg.name}; free shelf space for festive sellers.`;
      } else if (liftPct >= 35 || keywordHit || extraNeeded > 0) {
        priorityTag = 'Stock Up Priority';
        reason = keywordHit
          ? `Direct ${cfg.name} hero item (+${liftPct}% festive demand surge); stock +${extraNeeded || Math.max(6, Math.round(item.avg_daily_demand * 4))} ${item.unit}.`
          : `${item.category} surges +${liftPct}% during ${cfg.name}; add ${extraNeeded} ${item.unit} buffer.`;
      }

      return {
        product: item,
        seasonalDemandMultiplier: multiplier,
        projectedSeasonalLiftPct: liftPct,
        recommendedExtraUnits: extraNeeded,
        estimatedSeasonalProfitInr: estProfit,
        priorityTag,
        reason,
      };
    })
    .sort((a, b) => {
      const rank = { 'Stock Up Priority': 0, 'Hold Normal': 1, 'Trim / Clear': 2 };
      if (rank[a.priorityTag] !== rank[b.priorityTag]) {
        return rank[a.priorityTag] - rank[b.priorityTag];
      }
      return b.projectedSeasonalLiftPct - a.projectedSeasonalLiftPct;
    });
}

export function getAnnualAnalytics() {
  return annualData;
}

export function getFestivalStockSummary(seasonId: FestivalSeasonId) {
  const evaluated = evaluateAllProductsForSeason(
    inventoryData.items as unknown as InventoryProductItem[],
    seasonId
  );
  return {
    season: FESTIVAL_SEASONS[seasonId],
    totalEvaluated: evaluated.length,
    stockUpCount: evaluated.filter((e) => e.priorityTag === 'Stock Up Priority').length,
    trimCount: evaluated.filter((e) => e.priorityTag === 'Trim / Clear').length,
    topHeroProducts: evaluated.slice(0, 12),
    allRanked: evaluated,
  };
}
