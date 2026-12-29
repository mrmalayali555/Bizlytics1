import { useEffect, useState } from 'react';
import type { LanguageCode, StructuredRecommendation } from '@contracts/types';
import { translateWithSarvam } from '@/services/sarvam';

/**
 * Instant native Malayalam dictionaries for dynamic store alerts & categories
 * so UI + AI alerts work 100% in Malayalam immediately even offline or before Sarvam keys are set.
 */
const ML_EXACT_STRINGS: Record<string, string> = {
  'Smart Inventory': 'സ്മാർട്ട് ഇൻവെന്ററി',
  'Inventory Control': 'സ്റ്റോക്ക് നിയന്ത്രണം',
  'Expiry & Waste Prevention': 'കാലാവധി & പാഴാക്കൽ തടയൽ',
  'Profit Intelligence': 'ലാഭ വിശകലനം',
  'Working Capital': 'പ്രവർത്തന മൂലധനം',
  'Customer Intelligence': 'ഉപഭോക്തൃ വിശകലനം',
  'Demand Forecast': 'ഡിമാൻഡ് പ്രവചനം',
  'Reorder 25 stockout-risk items immediately': 'സ്റ്റോക്ക് തീരാൻ സാധ്യതയുള്ള 25 ഉൽപ്പന്നങ്ങൾ ഉടൻ റീഓർഡർ ചെയ്യുക',
  'Mark down 12 batches expiring within 14 days': '14 ദിവസത്തിനുള്ളിൽ കാലാവധി തീരുന്ന 12 ബാച്ചുകൾക്ക് ഡിസ്കൗണ്ട് നൽകുക',
  'Curb unapproved discounting on declining-margin items': 'ലാഭം കുറയുന്ന ഉൽപ്പന്നങ്ങളിലെ അനാവശ്യ ഡിസ്കൗണ്ടുകൾ നിയന്ത്രിക്കുക',
  'Release ₹36,140 tied up in slow & dead stock': 'വിൽക്കാതെ കിടക്കുന്ന സ്റ്റോക്കിലെ ₹36,140 മൂലധനം തിരിച്ചുപിടിക്കുക',
  '25 fast-moving products (including Palakkad Matta Rice (5 kg) and Kera Cold-Pressed Coconut Oil (1 L)) have Days of Cover equal to or below their supplier lead time.':
    'വേഗത്തിൽ വിൽക്കുന്ന 25 ഉൽപ്പന്നങ്ങളുടെ (പാലക്കാട് മട്ട അരി 5 kg, കേര വെളിച്ചെണ്ണ 1 L ഉൾപ്പെടെ) സ്റ്റോക്ക് വിതരണ സമയത്തേക്കാൾ കുറവാണ്.',
  '2 batches have already expired and 12 dairy, bakery, and frozen batches expire within 14 days.':
    '2 ബാച്ചുകളുടെ കാലാവധി കഴിഞ്ഞു; 12 പാൽ, ബേക്കറി, ഫ്രോസൺ ബാച്ചുകളുടെ കാലാവധി 14 ദിവസത്തിനുള്ളിൽ അവസാനിക്കും.',
  '6 items saw margin drops up to 4.2% due to promo discounts and fresh produce returns.':
    'പ്രമോ ഡിസ്കൗണ്ടുകളും പഴം-പച്ചക്കറി റിട്ടേണുകളും കാരണം 6 ഉൽപ്പന്നങ്ങളുടെ ലാഭവിഹിതം 4.2% വരെ കുറഞ്ഞു.',
  '7 specialty items (Almond Flour, Truffle Pretzels, Almond Milk) have not moved in 45–112 days.':
    '7 സ്പെഷ്യാലിറ്റി ഉൽപ്പന്നങ്ങൾ (ആൽമണ്ട് ഫ്ലോർ, ട്രഫിൾ പ്രെറ്റ്സെൽ, ആൽമണ്ട് മിൽക്ക്) 45–112 ദിവസമായി വിറ്റഴിക്കപ്പെട്ടിട്ടില്ല.',
  'Approve purchase order for the 25 stockout-risk SKUs today to prevent weekend stockouts.':
    'വാരാന്ത്യത്തിൽ സ്റ്റോക്ക് തീരാതിരിക്കാൻ 25 ഉൽപ്പന്നങ്ങൾക്കുള്ള പർച്ചേസ് ഓർഡർ ഇന്ന് തന്നെ നൽകുക.',
  'Quarantine 2 expired batches immediately and offer 15–25% markdown on items expiring in 1–3 days.':
    'കാലാവധി കഴിഞ്ഞ 2 ബാച്ചുകൾ മാറ്റി, 1–3 ദിവസത്തിനുള്ളിൽ തീരുന്നവയ്ക്ക് 15–25% ഡിസ്കൗണ്ട് നൽകുക.',
  'Audit promo discounts on Coconut Oil and Dairy; move high-shrinkage produce to daily chill replenishment.':
    'വെളിച്ചെണ്ണ, പാൽ ഡിസ്കൗണ്ടുകൾ പരിശോധിച്ച് പഴം-പച്ചക്കറികൾക്ക് പ്രതിദിന സ്റ്റോക്ക് ക്രമീകരിക്കുക.',
  'Halt repeat orders on dead stock and run a 25% checkout bundle discount to free working capital.':
    'വിൽക്കാത്ത ഉൽപ്പന്നങ്ങളുടെ പുതിയ ഓർഡർ നിർത്തി 25% ക്ലിയറൻസ് ഓഫറിലൂടെ പണം തിരികെ നേടുക.',
  'Healthy': 'മികച്ച നിലയിൽ',
  'Needs Attention': 'ശ്രദ്ധ ആവശ്യമാണ്',
  'Critical Risk': 'അതീവ ശ്രദ്ധ ആവശ്യം',
  'Urgent': 'അടിയന്തിരം',
  'High': 'ഉയർന്നത്',
  'Medium': 'ഇടത്തരം',
  'pending': 'ബാക്കിയുള്ളവ',
  'completed': 'പൂർത്തിയായി',
  'postponed': 'മാറ്റിവച്ചു',
  'dismissed': 'ഒഴിവാക്കി',
  'Complete': 'പൂർത്തിയാക്കുക',
  'Reopen': 'വീണ്ടും തുറക്കുക',
  'Postpone': 'മാറ്റിവയ്ക്കുക',
  'Dismiss': 'ഒഴിവാക്കുക',
  'Inspect Module →': 'വിശദമായി കാണുക →',
  'Derived from analytics': 'കണക്കുകളിൽ നിന്ന് തയ്യാറാക്കിയത്',
  'Estimate': 'ഏകദേശ കണക്ക്',
  'Est.': 'ഏകദേശം',
  'Payment Ledgers Not Uploaded': 'പേയ്‌മെന്റ് ലെഡ്ജറുകൾ അപ്‌ലോഡ് ചെയ്തിട്ടില്ല',
  'Search our 90 supermarket items in Products Catalog.': 'ഉൽപ്പന്ന പട്ടികയിലെ 90 സാധനങ്ങൾ പരിശോധിക്കുക.',
  'Explore Overview or Product Catalog.': 'അവലോകനം അല്ലെങ്കിൽ ഉൽപ്പന്ന പട്ടിക പരിശോധിക്കുക.',
  'Revenue': 'വരുമാനം',
  'Profitability': 'ലാഭക്ഷമത',
  'Inventory': 'സ്റ്റോക്ക്',
  'Formula & Weights (Actual Ratios)': 'ഫോർമുലയും വെയിറ്റുകളും (യഥാർത്ഥ അനുപാതം)',
  'Why the Score Stands Here': 'സ്കോർ നിലവിലെ നിലയിലെത്താൻ കാരണം',
  'How to Improve This Score': 'ഈ സ്കോർ എങ്ങനെ മെച്ചപ്പെടുത്താം',
  "Today's vs Yesterday's Sales": 'ഇന്നത്തെയും ഇന്നലത്തെയും വിൽപ്പന',
  '7-Day & 30-Day Sales': '7-ദിവസത്തെയും 30-ദിവസത്തെയും വിൽപ്പന',
  'Stockout & Expiry Risk': 'സ്റ്റോക്ക് തീരുന്നതും കാലാവധി അപകടവും',
  'All': 'എല്ലാം',
  'Pending': 'ബാക്കിയുള്ളവ',
  'Completed': 'പൂർത്തിയായി',
  'Postponed': 'മാറ്റിവച്ചു',
  'Dismissed': 'ഒഴിവാക്കി',
  'Evidence': 'കണ്ടെത്തിയ തെളിവ്',
  'Action': 'നടപടി',
  'Focus': 'ശ്രദ്ധിക്കേണ്ടത്',
  'Edit': 'മാറ്റുക',
  'Save Goal': 'ലക്ഷ്യം സേവ് ചെയ്യുക',
  'Remaining Target': 'ബാക്കിയുള്ള ലക്ഷ്യം',
  'Days Remaining': 'ബാക്കി ദിവസങ്ങൾ',
  'Required Daily Avg': 'വേണ്ട പ്രതിദിന ശരാശരി',
  'Projected Pace Total': 'നിലവിലെ വേഗതയിൽ പ്രതീക്ഷിക്കുന്നത്',
  'Other Departments': 'മറ്റ് വിഭാഗങ്ങൾ',
  'Net Sales (POS Billed Revenue)': 'മൊത്ത വിറ്റുവരവ് (POS ബിൽ തുക)',
  'Cost of Goods Sold (COGS) & Margin': 'വിൽപ്പന ചെലവും (COGS) മാർജിനും',
  'Inventory Valuation & PO Draft': 'സ്റ്റോക്ക് മൂല്യവും PO ഡ്രാഫ്റ്റും',
  'Payables, Receivables & Fixed Expenses': 'കൊടുക്കേണ്ടതും കിട്ടേണ്ടതുമായ തുകകൾ',
  'POS accrual accounting — Net Sales & COGS are not bank cash flow or paid supplier vouchers.':
    'POS ബില്ലിംഗ് കണക്കുകൾ മാത്രം — ഇത് ബാങ്ക് ക്യാഷ് ഫ്ലോ അല്ലെങ്കിൽ വിതരണക്കാർക്ക് നൽകിയ പണമല്ല.',
  'After discounts; settlement mode unlogged': 'ഡിസ്കൗണ്ടുകൾക്ക് ശേഷം; പേയ്‌മെന്റ് രീതി രേഖപ്പെടുത്തിയിട്ടില്ല',
  'Actual supplier dues, credit sales & rent/power expenses require accounting upload (never fabricated).':
    'വിതരണക്കാരുടെ കുടിശ്ശികയും വാടക/വൈദ്യുതി ചെലവുകളും അക്കൗണ്ടിംഗ് ഫയൽ വഴി അപ്‌ലോഡ് ചെയ്യേണ്ടതാണ്.',
  'Best Dept': 'മികച്ച വിഭാഗം',
  'Lowest Dept': 'കുറഞ്ഞ വിഭാഗം',
  'Separates measured bill/ticket/stockout facts from hypotheses and unknown factors.':
    'യഥാർത്ഥ ബിൽ/സ്റ്റോക്കൗട്ട് കണക്കുകളെ അനുമാനങ്ങളിൽ നിന്ന് വേർതിരിച്ച് കാണിക്കുന്നു.',
  'Investigate “Why did sales change?” →': '“വിൽപ്പന കുറഞ്ഞതിന്റെ കാരണം” പരിശോധിക്കുക →',
  'AI Business Analyst': 'AI ബിസിനസ് അനലിസ്റ്റ്',
  'Data-grounded queries · Dynamic charts': 'ഡാറ്റാധിഷ്ഠിത വിശകലനം · ചാർട്ടുകൾ',
  'Try asking': 'ചോദിച്ചു നോക്കൂ',
  'Verified Calculation Engine': 'കൃത്യമായ കണക്ക് എഞ്ചിൻ',
  'Generating reply...': 'മറുപടി തയ്യാറാക്കുന്നു...',
  'Analysing dataset...': 'ഡാറ്റ പരിശോധിക്കുന്നു...',
  'AI Unavailable · Verified Data Only': 'AI ലഭ്യമല്ല · കൃത്യമായ ഡാറ്റ മാത്രം',
  'AI Error · Verified Data Only': 'AI പിശക് · കൃത്യമായ ഡാറ്റ മാത്രം',
  'AI service unavailable:': 'AI സേവനം ലഭ്യമല്ല:',
  'Configure AI provider in Settings / Advisor →': 'ക്രമീകരണങ്ങളിൽ AI കീ നൽകുക →',
  'Not in dataset:': 'ഡാറ്റയിലില്ല:',
  'Notes:': 'കുറിപ്പുകൾ:',
  'Ask a question or request a chart...': 'ചോദ്യം ചോദിക്കൂ അല്ലെങ്കിൽ ചാർട്ട് ആവശ്യപ്പെടൂ...',
  'AI Business Advisor & Consultant': 'AI ബിസിനസ് ഉപദേഷ്ടാവും കൺസൾട്ടന്റും',
  'Generate AI Consultant Briefing': 'AI കൺസൾട്ടന്റ് റിപ്പോർട്ട് തയ്യാറാക്കുക',
  'Generating AI Briefing...': 'AI റിപ്പോർട്ട് തയ്യാറാക്കുന്നു...',
  'Ask': 'ചോദിക്കുക',
  'Generating...': 'തയ്യാറാക്കുന്നു...',
  'Data-Backed Recommendations': 'ഡാറ്റാധിഷ്ഠിത നിർദ്ദേശങ്ങൾ',
  'What-If Profit Simulator': 'What-If ലാഭ സിമുലേറ്റർ',
  'Observed Evidence': 'കണ്ടെത്തിയ തെളിവ്',
  'Reasoning': 'കാരണം',
  'Recommended Action': 'നിർദ്ദേശിച്ച നടപടി',
  'Impact': 'പ്രതീക്ഷിക്കുന്ന ഫലം',
  'Source': 'ഉറവിടം',
  'Limitations': 'പരിമിതികൾ',
  'AI Unavailable · Verified Calculation': 'AI ലഭ്യമല്ല · യഥാർത്ഥ കണക്കുകൾ',
};

const LANG_SCRIPT_REGEX: Partial<Record<LanguageCode, RegExp>> = {
  ml: /[\u0D00-\u0D7F]/,
  hi: /[\u0900-\u097F]/,
  mr: /[\u0900-\u097F]/,
  ta: /[\u0B80-\u0BFF]/,
  te: /[\u0C00-\u0C7F]/,
  bn: /[\u0980-\u09FF]/,
};

/**
 * Returns true if `text` already contains characters in `lang`'s native Indic script
 * (or always true for English / empty text).
 */
export function hasTargetLanguageScript(text: string | undefined | null, lang: LanguageCode): boolean {
  if (!text || !text.trim() || lang === 'en') return true;
  const re = LANG_SCRIPT_REGEX[lang];
  if (!re) return true;
  return re.test(text);
}

const HI_EXACT_STRINGS: Record<string, string> = {
  'Smart Inventory': 'स्मार्ट इन्वेंटरी',
  'Inventory Control': 'स्टॉक नियंत्रण',
  'Expiry & Waste Prevention': 'एक्सपायरी व नुकसान रोकथाम',
  'Profit Intelligence': 'मुनाफ़ा विश्लेषण',
  'Working Capital': 'वर्किंग कैपिटल',
  'Customer Intelligence': 'ग्राहक विश्लेषण',
  'Reorder 25 stockout-risk items immediately': 'स्टॉक खत्म होने वाले 25 उत्पाद तुरंत रीऑर्डर करें',
  'Mark down 12 batches expiring within 14 days': '14 दिन में एक्सपायर होने वाले 12 बैच पर छूट दें',
  'Curb unapproved discounting on declining-margin items': 'कम होते मार्जिन वाले उत्पादों पर अनावश्यक डिस्काउंट रोकें',
  'Release ₹36,140 tied up in slow & dead stock': 'धीमे व डेड स्टॉक में फंसे ₹36,140 मुक्त करें',
};

export function translateStaticKnown(text: string, lang: LanguageCode): string | null {
  if (lang === 'en') return text;
  if (lang === 'ml' && ML_EXACT_STRINGS[text]) return ML_EXACT_STRINGS[text];
  if (lang === 'hi' && HI_EXACT_STRINGS[text]) return HI_EXACT_STRINGS[text];
  return null;
}

/**
 * Translates an array of StructuredRecommendation objects cleanly via native dictionary
 * plus live Sarvam translation (mayura:v1) with caching when Sarvam keys are configured.
 */
export function useTranslatedRecommendations(
  recs: StructuredRecommendation[],
  lang: LanguageCode
): StructuredRecommendation[] {
  const recsKey = recs.map((r) => `${r.action_id}:${r.title}:${r.observed}`).join('\u0001');
  const [translated, setTranslated] = useState<StructuredRecommendation[]>(recs);

  useEffect(() => {
    if (lang === 'en' || recs.length === 0) {
      setTranslated((prev) => (prev.length === 0 && recs.length === 0 ? prev : recs));
      return;
    }

    // Immediate pass using local curated translations
    const instant = recs.map((r) => ({
      ...r,
      category: translateStaticKnown(r.category, lang) || r.category,
      title: translateStaticKnown(r.title, lang) || r.title,
      observed: translateStaticKnown(r.observed, lang) || r.observed,
      recommended_action: translateStaticKnown(r.recommended_action, lang) || r.recommended_action,
      why_it_matters: translateStaticKnown(r.why_it_matters, lang) || r.why_it_matters,
    }));
    setTranslated(instant);

    let active = true;
    void (async () => {
      const resolved = await Promise.all(
        instant.map(async (r, idx) => {
          const orig = recs[idx];
          const needCat = !translateStaticKnown(orig.category, lang);
          const needTitle = !translateStaticKnown(orig.title, lang);
          const needObs = !translateStaticKnown(orig.observed, lang);
          const needAct = !translateStaticKnown(orig.recommended_action, lang);

          if (!needCat && !needTitle && !needObs && !needAct) {
            return r;
          }

          const [cTx, tTx, oTx, aTx] = await Promise.all([
            needCat ? translateWithSarvam(orig.category, lang, 'en') : Promise.resolve({ translatedText: r.category }),
            needTitle ? translateWithSarvam(orig.title, lang, 'en') : Promise.resolve({ translatedText: r.title }),
            needObs ? translateWithSarvam(orig.observed, lang, 'en') : Promise.resolve({ translatedText: r.observed }),
            needAct ? translateWithSarvam(orig.recommended_action, lang, 'en') : Promise.resolve({ translatedText: r.recommended_action }),
          ]);

          return {
            ...r,
            category: cTx.translatedText || r.category,
            title: tTx.translatedText || r.title,
            observed: oTx.translatedText || r.observed,
            recommended_action: aTx.translatedText || r.recommended_action,
          };
        })
      );

      if (active) setTranslated(resolved);
    })();

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recsKey, lang]);

  return translated;
}

function shallowEqualMap(a: Record<string, string>, b: Record<string, string>): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => a[k] === b[k]);
}

/**
 * Translates an arbitrary list of dynamic UI strings into `lang` using curated native
 * dictionaries first and Sarvam AI (mayura:v1) batch translation with caching as fallback.
 */
export function useTranslatedTextMap(texts: string[], lang: LanguageCode): Record<string, string> {
  const uniqueKey = texts.filter(Boolean).join('\u0001');
  const [txMap, setTxMap] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    if (lang !== 'en') {
      for (const s of texts) {
        if (!s) continue;
        const known = translateStaticKnown(s, lang);
        if (known) init[s] = known;
      }
    }
    return init;
  });

  useEffect(() => {
    const cleanList = Array.from(new Set(texts.map((t) => t.trim()).filter(Boolean)));
    if (lang === 'en' || cleanList.length === 0) {
      setTxMap((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }

    const immediate: Record<string, string> = {};
    const pending: string[] = [];
    for (const txt of cleanList) {
      const known = translateStaticKnown(txt, lang);
      if (known) {
        immediate[txt] = known;
      } else {
        pending.push(txt);
      }
    }
    setTxMap((prev) => (shallowEqualMap(prev, immediate) ? prev : immediate));

    if (pending.length === 0) return;

    let active = true;
    void (async () => {
      const next: Record<string, string> = { ...immediate };
      // Chunk lines up to ~750 chars each so Sarvam /translate finishes cleanly in minimal requests
      const chunks: string[][] = [];
      let cur: string[] = [];
      let len = 0;
      for (const p of pending) {
        const clean = p.replace(/\n+/g, ' ');
        if (len + clean.length + 1 > 720 && cur.length > 0) {
          chunks.push(cur);
          cur = [];
          len = 0;
        }
        cur.push(clean);
        len += clean.length + 1;
      }
      if (cur.length > 0) chunks.push(cur);

      await Promise.all(
        chunks.map(async (chunk) => {
          if (chunk.length === 1) {
            const res = await translateWithSarvam(chunk[0], lang, 'en');
            if (res.usedSarvam && res.translatedText) {
              next[chunk[0]] = res.translatedText;
            }
            return;
          }
          const joined = chunk.join('\n');
          const res = await translateWithSarvam(joined, lang, 'en');
          if (res.usedSarvam && res.translatedText) {
            const lines = res.translatedText.split('\n');
            if (lines.length === chunk.length) {
              chunk.forEach((orig, idx) => {
                if (lines[idx]?.trim()) next[orig] = lines[idx].trim();
              });
              return;
            }
          }
          // Fallback to individual translation if newline alignment shifted
          const singles = await Promise.all(
            chunk.map((orig) => translateWithSarvam(orig, lang, 'en'))
          );
          chunk.forEach((orig, idx) => {
            if (singles[idx].usedSarvam && singles[idx].translatedText) {
              next[orig] = singles[idx].translatedText;
            }
          });
        })
      );

      if (active) setTxMap((prev) => (shallowEqualMap(prev, next) ? prev : next));
    })();

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uniqueKey, lang]);

  return txMap;
}
