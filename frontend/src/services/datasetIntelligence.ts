import type {
  ColumnProfile,
  DataQualityIssue,
  DatasetAnomaly,
  DatasetCorrelation,
  DatasetIntelligenceSummary,
  DetectedColumnType,
  NormalizedTransactionRow,
} from '@/types/bi';

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function parseIsoDate(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  const s = String(raw).trim();
  if (!s) return null;

  // Excel serial number (reasonable range 1980..2050)
  if (/^\d{5}(?:\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial >= 29221 && serial <= 55000) {
      const epoch = Date.UTC(1899, 11, 30);
      const dt = new Date(epoch + Math.floor(serial) * 86400000);
      if (!Number.isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
    }
  }

  // ISO YYYY-MM-DD or YYYY-MM-DDTHH:MM...
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmyMatch) {
    const a = Number(dmyMatch[1]);
    const b = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (y >= 1900 && y <= 2100) {
      const day = a > 12 ? a : b > 12 ? b : a;
      const month = a > 12 ? b : b > 12 ? a : b;
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return `${String(y).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
    }
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime()) && parsed.getUTCFullYear() >= 1900 && parsed.getUTCFullYear() <= 2100) {
    return parsed.toISOString().slice(0, 10);
  }
  return null;
}

export function getWeekdayFromIso(isoDate: string | null): string | null {
  if (!isoDate) return null;
  const dt = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return null;
  return WEEKDAY_NAMES[dt.getUTCDay()] || null;
}

export function parseNumericValue(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'boolean') return null;
  const cleaned = String(raw)
    .trim()
    .replace(/[₹$,€£\s]/g, '')
    .replace(/^rs\.?/i, '')
    .replace(/^inr/i, '')
    .replace(/%$/, '');
  if (!cleaned || cleaned === '-' || cleaned.toLowerCase() === 'null' || cleaned.toLowerCase() === 'na' || cleaned.toLowerCase() === 'n/a') {
    return null;
  }
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function median(sorted: number[]): number {
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function pearsonCorrelation(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 4 || n !== ys.length) return null;
  const meanX = xs.reduce((s, v) => s + v, 0) / n;
  const meanY = ys.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  const denom = Math.sqrt(dx2 * dy2);
  if (denom === 0) return null;
  return num / denom;
}

function inferColumnDescription(name: string, type: DetectedColumnType, uniqueCount: number, total: number): string {
  const l = name.toLowerCase();
  if (l.includes('date') || l.includes('time') || type === 'date') return 'Date/time field used for period comparisons and trend analysis.';
  if (l.includes('profit') || l.includes('margin')) return 'Profitability metric measuring earnings after cost of goods.';
  if (l.includes('rev') || l.includes('sales') || l.includes('amount') || l.includes('total')) return 'Sales/revenue monetary figure.';
  if (l.includes('cost') || l.includes('cogs')) return 'Purchase/cost of goods figure.';
  if (l.includes('price') || l.includes('mrp') || l.includes('rate')) return 'Unit selling price.';
  if (l.includes('qty') || l.includes('quant') || l.includes('unit')) return 'Quantity of units sold or stocked.';
  if (l.includes('stock') || l.includes('inventory')) return 'Inventory balance / on-hand stock level.';
  if (l.includes('cust') || l.includes('loyalty') || l.includes('buyer')) return 'Customer identifier for repeat & purchasing pattern analysis.';
  if (l.includes('bill') || l.includes('order') || l.includes('invoice') || l.includes('receipt')) return 'Order/transaction identifier.';
  if (l.includes('prod') || l.includes('item') || l.includes('sku')) return 'Product identifier or name.';
  if (l.includes('cat') || l.includes('dept')) return 'Product category or department.';
  if (l.includes('disc')) return 'Discount amount applied to the line item.';
  if (l.includes('ret')) return 'Returned quantity or return loss.';
  if (l.includes('exp')) return 'Batch expiry date.';
  if (type === 'currency') return 'Monetary column inferred from formatting/name.';
  if (type === 'number') return 'Numeric measure column.';
  if (type === 'boolean') return 'Boolean true/false flag.';
  if (type === 'id') return `Identifier column (${uniqueCount} unique values across ${total} rows).`;
  if (type === 'categorical') return `Categorical grouping column (${uniqueCount} distinct values).`;
  return 'Text descriptor column.';
}

export function profileColumns(
  headers: string[],
  rows: Array<Record<string, string | number | boolean | null>>
): ColumnProfile[] {
  const total = rows.length;
  return headers.map((name) => {
    let nullCount = 0;
    let numCount = 0;
    let dateCount = 0;
    let boolCount = 0;
    let currencyHint = /inr|price|cost|rev|sales|profit|amount|total|disc|₹|\$|fee|tax|mrp|rate|value/i.test(name);
    const nums: number[] = [];
    const dates: string[] = [];
    const freq = new Map<string, number>();
    const samples: string[] = [];

    for (const row of rows) {
      const val = row[name];
      if (val === null || val === undefined || String(val).trim() === '') {
        nullCount += 1;
        continue;
      }
      const str = String(val).trim();
      if (samples.length < 4 && !samples.includes(str)) samples.push(str.slice(0, 40));
      freq.set(str, (freq.get(str) || 0) + 1);

      if (/[₹$€£]/.test(str)) currencyHint = true;
      if (/^(true|false|yes|no)$/i.test(str)) {
        boolCount += 1;
        continue;
      }
      const num = parseNumericValue(val);
      if (num !== null) {
        numCount += 1;
        nums.push(num);
        // Check if it looks like an Excel date serial only when header hints at date
        if (/date|expir|time|created/i.test(name)) {
          const d = parseIsoDate(val);
          if (d) {
            dateCount += 1;
            dates.push(d);
          }
        }
        continue;
      }
      const dt = parseIsoDate(val);
      if (dt) {
        dateCount += 1;
        dates.push(dt);
      }
    }

    const nonNull = total - nullCount;
    const uniqueCount = freq.size;
    let inferredType: DetectedColumnType = 'text';

    if (nonNull > 0 && dateCount / nonNull >= 0.7) {
      inferredType = 'date';
    } else if (nonNull > 0 && boolCount / nonNull >= 0.8) {
      inferredType = 'boolean';
    } else if (nonNull > 0 && numCount / nonNull >= 0.75) {
      inferredType = currencyHint ? 'currency' : 'number';
    } else if (/(^|_)(id|sku|code|barcode|invoice|bill|order_id)($|_)/i.test(name) && uniqueCount / Math.max(1, nonNull) > 0.35) {
      inferredType = 'id';
    } else if (uniqueCount <= Math.min(30, Math.max(5, nonNull * 0.35))) {
      inferredType = 'categorical';
    } else {
      inferredType = 'text';
    }

    const profile: ColumnProfile = {
      name,
      inferredType,
      nonNullCount: nonNull,
      nullCount,
      nullPct: Number(((nullCount / Math.max(1, total)) * 100).toFixed(1)),
      uniqueCount,
      sampleValues: samples,
      description: inferColumnDescription(name, inferredType, uniqueCount, total),
    };

    if ((inferredType === 'number' || inferredType === 'currency') && nums.length > 0) {
      const sorted = [...nums].sort((a, b) => a - b);
      const sum = nums.reduce((s, v) => s + v, 0);
      const mean = sum / nums.length;
      const variance = nums.reduce((s, v) => s + (v - mean) * (v - mean), 0) / nums.length;
      profile.numericStats = {
        min: Number(sorted[0].toFixed(2)),
        max: Number(sorted[sorted.length - 1].toFixed(2)),
        mean: Number(mean.toFixed(2)),
        median: Number(median(sorted).toFixed(2)),
        stdDev: Number(Math.sqrt(variance).toFixed(2)),
        sum: Number(sum.toFixed(2)),
      };
    }

    if (inferredType === 'date' && dates.length > 0) {
      const sortedDates = [...dates].sort();
      profile.dateRange = {
        min: sortedDates[0],
        max: sortedDates[sortedDates.length - 1],
      };
    }

    if (inferredType === 'categorical' || (inferredType === 'text' && uniqueCount <= 15)) {
      profile.topValues = Array.from(freq.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([value, count]) => ({ value, count }));
    }

    return profile;
  });
}

export function buildDatasetIntelligence(
  datasetName: string,
  headers: string[],
  rawRows: Array<Record<string, string | number | boolean | null>>,
  normalizedRows: NormalizedTransactionRow[],
  duplicateRowsCount: number,
  invalidRowsCount: number
): DatasetIntelligenceSummary {
  const columns = profileColumns(headers, rawRows);
  const recordCount = rawRows.length;
  const missingValuesTotal = columns.reduce((s, c) => s + c.nullCount, 0);
  const totalCells = Math.max(1, recordCount * Math.max(1, headers.length));

  // Date range
  const validDates = normalizedRows
    .map((r) => r.date)
    .filter((d): d is string => Boolean(d))
    .sort();
  const dateRange =
    validDates.length > 0
      ? { start: validDates[0], end: validDates[validDates.length - 1] }
      : null;

  // Warnings
  const warnings: DataQualityIssue[] = [];
  if (recordCount < 10) {
    warnings.push({
      id: 'warn_small_sample',
      severity: 'warning',
      code: 'SMALL_SAMPLE',
      message: `Small dataset (${recordCount} rows); statistical trends and correlations may be unstable.`,
      affectedRows: recordCount,
    });
  }
  if (duplicateRowsCount > 0) {
    warnings.push({
      id: 'warn_dups',
      severity: duplicateRowsCount > recordCount * 0.1 ? 'error' : 'warning',
      code: 'DUPLICATE_ROWS',
      message: `Detected ${duplicateRowsCount} duplicate row(s).`,
      affectedRows: duplicateRowsCount,
    });
  }
  if (invalidRowsCount > 0) {
    warnings.push({
      id: 'warn_invalid',
      severity: 'warning',
      code: 'INVALID_NUMBERS',
      message: `Detected ${invalidRowsCount} row(s) with invalid/negative numeric or unparseable date values.`,
      affectedRows: invalidRowsCount,
    });
  }
  for (const col of columns) {
    if (col.nullPct >= 15) {
      warnings.push({
        id: `warn_null_${col.name}`,
        severity: col.nullPct >= 50 ? 'error' : 'warning',
        code: 'MISSING_VALUES',
        column: col.name,
        message: `Column "${col.name}" is missing ${col.nullPct}% of values (${col.nullCount} empty cells).`,
        affectedRows: col.nullCount,
      });
    }
  }

  // Quality score (0..100)
  const missingPenalty = Math.min(35, Math.round((missingValuesTotal / totalCells) * 100));
  const dupPenalty = Math.min(20, Math.round((duplicateRowsCount / Math.max(1, recordCount)) * 40));
  const invalidPenalty = Math.min(25, Math.round((invalidRowsCount / Math.max(1, recordCount)) * 50));
  const qualityScore = Math.max(10, Math.min(100, 100 - missingPenalty - dupPenalty - invalidPenalty));
  const qualityStatus = qualityScore >= 80 ? 'good' : qualityScore >= 55 ? 'warning' : 'poor';

  // Correlations across numeric columns
  const numericCols = columns.filter(
    (c) => (c.inferredType === 'number' || c.inferredType === 'currency') && c.numericStats && c.numericStats.stdDev > 0
  );
  const correlations: DatasetCorrelation[] = [];
  for (let i = 0; i < numericCols.length && correlations.length < 8; i++) {
    for (let j = i + 1; j < numericCols.length && correlations.length < 8; j++) {
      const colA = numericCols[i].name;
      const colB = numericCols[j].name;
      const xs: number[] = [];
      const ys: number[] = [];
      for (const row of rawRows) {
        const a = parseNumericValue(row[colA]);
        const b = parseNumericValue(row[colB]);
        if (a !== null && b !== null) {
          xs.push(a);
          ys.push(b);
        }
      }
      const r = pearsonCorrelation(xs, ys);
      if (r === null || Math.abs(r) < 0.35) continue;
      const rounded = Number(r.toFixed(2));
      const absR = Math.abs(rounded);
      const strength = absR >= 0.7 ? 'strong' : absR >= 0.45 ? 'moderate' : 'weak';
      const direction = rounded >= 0 ? 'positive' : 'negative';
      correlations.push({
        columnA: colA,
        columnB: colB,
        pearsonR: rounded,
        strength,
        direction,
        interpretation: `${strength === 'strong' ? 'Strong' : 'Moderate'} ${direction} linear relationship (r = ${rounded}) between "${colA}" and "${colB}" across ${xs.length} paired rows.`,
      });
    }
  }
  correlations.sort((a, b) => Math.abs(b.pearsonR) - Math.abs(a.pearsonR));

  // Anomaly detection (z-score > 2.5 on numeric business columns OR daily aggregated revenue)
  const anomalies: DatasetAnomaly[] = [];
  const dailyRev = new Map<string, number>();
  for (const nr of normalizedRows) {
    if (nr.date && nr.revenue !== null) {
      dailyRev.set(nr.date, (dailyRev.get(nr.date) || 0) + nr.revenue);
    }
  }
  if (dailyRev.size >= 7) {
    const entries = Array.from(dailyRev.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    const vals = entries.map((e) => e[1]);
    const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
    const std = Math.sqrt(vals.reduce((s, v) => s + (v - mean) * (v - mean), 0) / vals.length);
    if (std > 0) {
      entries.forEach(([dt, v], idx) => {
        const z = (v - mean) / std;
        if (Math.abs(z) >= 2.2) {
          anomalies.push({
            rowIndex: idx,
            column: 'Daily Revenue',
            value: Math.round(v),
            expectedMean: Math.round(mean),
            zScore: Number(z.toFixed(2)),
            date: dt,
            label: dt,
            direction: z > 0 ? 'spike' : 'drop',
            description: `${dt}: revenue ${Math.round(v).toLocaleString('en-IN')} is ${z > 0 ? 'significantly above' : 'significantly below'} daily mean ${Math.round(mean).toLocaleString('en-IN')} (z = ${z.toFixed(2)}).`,
          });
        }
      });
    }
  } else {
    for (const col of numericCols.slice(0, 3)) {
      const stats = col.numericStats!;
      if (stats.stdDev <= 0) continue;
      rawRows.forEach((row, idx) => {
        const v = parseNumericValue(row[col.name]);
        if (v === null) return;
        const z = (v - stats.mean) / stats.stdDev;
        if (Math.abs(z) >= 2.6 && anomalies.length < 10) {
          anomalies.push({
            rowIndex: idx,
            column: col.name,
            value: Number(v.toFixed(2)),
            expectedMean: stats.mean,
            zScore: Number(z.toFixed(2)),
            date: normalizedRows[idx]?.date || undefined,
            label: normalizedRows[idx]?.product || `Row ${idx + 1}`,
            direction: z > 0 ? 'spike' : 'drop',
            description: `Row ${idx + 1} (${col.name} = ${v.toLocaleString('en-IN')}) deviates sharply from mean ${stats.mean.toLocaleString('en-IN')} (z = ${z.toFixed(2)}).`,
          });
        }
      });
    }
  }
  anomalies.sort((a, b) => Math.abs(b.zScore) - Math.abs(a.zScore));

  // Trend detection (compare first half vs second half of date-ordered records)
  const trends: DatasetIntelligenceSummary['trends'] = [];
  if (dailyRev.size >= 4) {
    const sortedDays = Array.from(dailyRev.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    const mid = Math.floor(sortedDays.length / 2);
    const firstAvg = sortedDays.slice(0, mid).reduce((s, e) => s + e[1], 0) / Math.max(1, mid);
    const secondAvg = sortedDays.slice(mid).reduce((s, e) => s + e[1], 0) / Math.max(1, sortedDays.length - mid);
    const chg = firstAvg > 0 ? ((secondAvg - firstAvg) / firstAvg) * 100 : 0;
    trends.push({
      metric: 'Daily Revenue',
      direction: Math.abs(chg) < 2 ? 'flat' : chg > 0 ? 'up' : 'down',
      changePct: Number(chg.toFixed(1)),
      description: `Second half avg daily revenue (${Math.round(secondAvg).toLocaleString('en-IN')}) vs first half (${Math.round(firstAvg).toLocaleString('en-IN')}): ${chg >= 0 ? '+' : ''}${chg.toFixed(1)}%.`,
    });
  }

  const dailyProf = new Map<string, number>();
  for (const nr of normalizedRows) {
    if (nr.date && nr.profit !== null) {
      dailyProf.set(nr.date, (dailyProf.get(nr.date) || 0) + nr.profit);
    }
  }
  if (dailyProf.size >= 4) {
    const sortedDays = Array.from(dailyProf.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    const mid = Math.floor(sortedDays.length / 2);
    const firstAvg = sortedDays.slice(0, mid).reduce((s, e) => s + e[1], 0) / Math.max(1, mid);
    const secondAvg = sortedDays.slice(mid).reduce((s, e) => s + e[1], 0) / Math.max(1, sortedDays.length - mid);
    const chg = firstAvg !== 0 ? ((secondAvg - firstAvg) / Math.abs(firstAvg)) * 100 : 0;
    trends.push({
      metric: 'Daily Profit',
      direction: Math.abs(chg) < 2 ? 'flat' : chg > 0 ? 'up' : 'down',
      changePct: Number(chg.toFixed(1)),
      description: `Second half avg daily profit (${Math.round(secondAvg).toLocaleString('en-IN')}) vs first half (${Math.round(firstAvg).toLocaleString('en-IN')}): ${chg >= 0 ? '+' : ''}${chg.toFixed(1)}%.`,
    });
  }

  const datePart = dateRange ? ` covering ${dateRange.start} to ${dateRange.end}` : '';
  const summary = `Dataset "${datasetName}" contains ${recordCount.toLocaleString('en-IN')} records across ${headers.length} columns${datePart}. Quality score: ${qualityScore}/100 (${missingValuesTotal} missing cells, ${duplicateRowsCount} duplicate rows, ${invalidRowsCount} invalid rows).`;

  return {
    generatedAtIso: new Date().toISOString(),
    recordCount,
    columnCount: headers.length,
    dateRange,
    summary,
    qualityScore,
    qualityStatus,
    columns,
    missingValuesTotal,
    duplicateRowsCount,
    invalidRowsCount,
    warnings,
    trends,
    correlations: correlations.slice(0, 6),
    anomalies: anomalies.slice(0, 8),
  };
}
