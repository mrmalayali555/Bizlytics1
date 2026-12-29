export interface LiveInternetSignals {
  fetchedAtIst: string;
  todayIso: string;
  dayOfWeek: string;
  currentMonthName: string;
  kochiWeatherSummary: string;
  upcomingInternetHolidays: Array<{ title: string; snippet: string }>;
  weatherDaily: Array<{ date: string; maxTempC: number; rainMm: number }>;
}

const CACHE_KEY = 'bizlytics_live_internet_signals_v1';
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function getCurrentIstDateContext() {
  const now = new Date();
  const istString = now.toLocaleString('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const todayIso = istString.slice(0, 10);
  const istDate = new Date(`${todayIso}T00:00:00Z`);
  const monthIdx = istDate.getUTCMonth();
  const nextMonthIdx = (monthIdx + 1) % 12;
  const year = istDate.getUTCFullYear();
  const nextMonthYear = nextMonthIdx === 0 ? year + 1 : year;

  return {
    todayIso,
    dayOfWeek: WEEKDAYS[istDate.getUTCDay()] || 'Tuesday',
    currentMonthName: MONTHS[monthIdx] || 'December',
    nextMonthName: MONTHS[nextMonthIdx] || 'January',
    year,
    nextMonthYear,
    fetchedAtIst: `${todayIso}T${now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour12: false })}+05:30`,
  };
}

/**
 * Autonomously fetches live internet weather (Open-Meteo Kochi, Kerala) and
 * live upcoming Indian/Kerala festival & holiday context (Wikimedia Search API)
 * anchored to the current real-world date — zero user manual input needed.
 */
export async function fetchLiveInternetSignals(extraTopic = ''): Promise<LiveInternetSignals> {
  const dateCtx = getCurrentIstDateContext();
  const cacheTag = `${dateCtx.todayIso}:${extraTopic.slice(0, 40)}`;

  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { tag: string; ts: number; data: LiveInternetSignals };
      if (parsed.tag === cacheTag && Date.now() - parsed.ts < CACHE_TTL_MS) {
        return parsed.data;
      }
    }
  } catch {
    // ignore storage read errors
  }

  let kochiWeatherSummary = 'Tropical coastal weather in Kochi (~32°C).';
  const weatherDaily: Array<{ date: string; maxTempC: number; rainMm: number }> = [];
  const upcomingInternetHolidays: Array<{ title: string; snippet: string }> = [];

  // 1) Live Kochi 5-day weather forecast from Open-Meteo (affects beverages, fresh produce, hot tea & snacks)
  const weatherPromise = fetch(
    'https://api.open-meteo.com/v1/forecast?latitude=9.9312&longitude=76.2673&daily=temperature_2m_max,precipitation_sum&timezone=Asia%2FKolkata&forecast_days=5'
  )
    .then(async (r) => {
      if (!r.ok) return;
      const w = (await r.json()) as {
        daily?: { time?: string[]; temperature_2m_max?: number[]; precipitation_sum?: number[] };
      };
      const times = w.daily?.time || [];
      const temps = w.daily?.temperature_2m_max || [];
      const rains = w.daily?.precipitation_sum || [];
      for (let i = 0; i < times.length; i++) {
        weatherDaily.push({
          date: times[i],
          maxTempC: Number((temps[i] ?? 32).toFixed(1)),
          rainMm: Number((rains[i] ?? 0).toFixed(1)),
        });
      }
      if (weatherDaily.length > 0) {
        const rainyDays = weatherDaily.filter((d) => d.rainMm >= 1.0);
        const maxT = Math.max(...weatherDaily.map((d) => d.maxTempC));
        kochiWeatherSummary =
          rainyDays.length > 0
            ? `Live Kochi forecast: highs up to ${maxT}°C with rain expected on ${rainyDays.map((d) => d.date).join(', ')} (${rainyDays[0].rainMm}mm) — boosts tea, hot snacks & staples delivery.`
            : `Live Kochi forecast: warm & dry ${weatherDaily[0].maxTempC}–${maxT}°C over next 5 days — boosts chilled dairy, juices & soft drinks.`;
      }
    })
    .catch(() => {
      // keep default summary
    });

  // 2) Live Wikipedia search for festivals & shopping seasons around current month & next month in India/Kerala
  const holidaySearchTerms = [
    `${dateCtx.currentMonthName} ${dateCtx.nextMonthName} festivals holidays Kerala India ${dateCtx.nextMonthYear}`,
    extraTopic || `Public holidays in India ${dateCtx.year} ${dateCtx.nextMonthYear} Diwali Onam Pongal Vishu`,
  ];

  const wikiPromises = holidaySearchTerms.map((q) =>
    fetch(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        q
      )}&format=json&origin=*&srlimit=3`
    )
      .then(async (r) => {
        if (!r.ok) return;
        const j = (await r.json()) as {
          query?: { search?: Array<{ title?: string; snippet?: string }> };
        };
        for (const item of j.query?.search || []) {
          if (item.title && item.snippet) {
            const cleanSnippet = item.snippet
              .replace(/<[^>]+>/g, '')
              .replace(/&quot;/g, '"')
              .replace(/&#039;/g, "'")
              .replace(/\s+/g, ' ')
              .trim();
            if (!upcomingInternetHolidays.some((h) => h.title === item.title)) {
              upcomingInternetHolidays.push({
                title: item.title,
                snippet: cleanSnippet,
              });
            }
          }
        }
      })
      .catch(() => {
        // ignore network timeout
      })
  );

  await Promise.all([weatherPromise, ...wikiPromises]);

  const data: LiveInternetSignals = {
    fetchedAtIst: dateCtx.fetchedAtIst,
    todayIso: dateCtx.todayIso,
    dayOfWeek: dateCtx.dayOfWeek,
    currentMonthName: dateCtx.currentMonthName,
    kochiWeatherSummary,
    upcomingInternetHolidays: upcomingInternetHolidays.slice(0, 6),
    weatherDaily,
  };

  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ tag: cacheTag, ts: Date.now(), data }));
  } catch {
    // ignore storage errors
  }

  return data;
}
