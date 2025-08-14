import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Sun, Moon, Umbrella, Wind, Droplets, ThermometerSun, History as HistoryIcon, RefreshCcw, AlertTriangle, MapPin, Search } from "lucide-react";

// -------------------------
// Utilities
// -------------------------
const OW_KEY = import.meta.env?.VITE_OPENWEATHER_API_KEY;
const USE_MOCK = !OW_KEY;

const cToF = (c) => (c * 9) / 5 + 32;
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

function kelvinToCelsius(k) {
  return Math.round(k - 273.15);
}

function titleCase(s) {
  return s.replace(/\b\w/g, (m) => m.toUpperCase());
}

function degToCardinal(deg) {
  const dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  return dirs[Math.round(deg / 22.5) % 16];
}

// Outfit recommendation logic
function getOutfitAdvice({ tempC, conditionMain, wind, humidity }) {
  const advice = [];

  // Temperature-based layers
  if (tempC <= 0) advice.push("Heavy coat, gloves, and a beanie");
  else if (tempC <= 10) advice.push("Warm jacket and layers");
  else if (tempC <= 18) advice.push("Light jacket or hoodie");
  else if (tempC <= 26) advice.push("T-shirt or breathable layers");
  else advice.push("Very light clothing; stay hydrated");

  // Condition-based items
  const cond = (conditionMain || "").toLowerCase();
  if (/(rain|drizzle|thunder)/.test(cond)) advice.push("Take an umbrella");
  if (/clear/.test(cond)) advice.push("Sunglasses suggested");
  if (/snow/.test(cond)) advice.push("Waterproof boots");

  // Wind / humidity extras
  if (wind && wind > 30) advice.push("Windbreaker recommended");
  if (humidity && humidity > 75 && tempC > 24) advice.push("Choose breathable fabrics");

  return [...new Set(advice)];
}

// -------------------------
// Mock data (deterministic by city name)
// -------------------------
const MOCK_CITIES = [
  { name: "Hyderabad", country: "IN", lat: 17.385, lon: 78.4867 },
  { name: "Mumbai", country: "IN", lat: 19.076, lon: 72.8777 },
  { name: "Bengaluru", country: "IN", lat: 12.9716, lon: 77.5946 },
  { name: "Delhi", country: "IN", lat: 28.6139, lon: 77.2090 },
  { name: "Chennai", country: "IN", lat: 13.0827, lon: 80.2707 },
  { name: "London", country: "GB", lat: 51.5072, lon: -0.1276 },
  { name: "New York", country: "US", lat: 40.7128, lon: -74.0060 },
  { name: "Tokyo", country: "JP", lat: 35.6762, lon: 139.6503 },
  { name: "Sydney", country: "AU", lat: -33.8688, lon: 151.2093 },
];

function mockWeatherForCity(city) {
  // Create deterministic pseudo-random by hashing city name
  let hash = 0;
  for (let i = 0; i < city.length; i++) hash = (hash * 31 + city.charCodeAt(i)) >>> 0;
  const tempC = Math.round(((hash % 4000) / 4000) * 35); // 0..35 C
  const conditions = ["Clear", "Clouds", "Rain", "Drizzle", "Thunderstorm", "Snow", "Mist"];
  const conditionMain = conditions[hash % conditions.length];
  const wind = (hash % 50) + 1; // 1..50 km/h
  const humidity = (hash % 60) + 20; // 20..80
  return {
    name: city,
    sys: { country: "" },
    weather: [{ main: conditionMain, description: conditionMain.toLowerCase() }],
    main: { temp: 273.15 + tempC, humidity },
    wind: { speed: wind / 3.6, deg: hash % 360 }, // m/s internally like OpenWeather
  };
}

// -------------------------
// API layer with retry + mock fallback
// -------------------------
async function fetchWithRetry(url, options = {}, retries = 2) {
  try {
    const res = await fetch(url, options);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    if (retries > 0) {
      await sleep(400 * (3 - retries));
      return fetchWithRetry(url, options, retries - 1);
    }
    throw e;
  }
}

async function geocodeCity(q) {
  if (USE_MOCK) {
    return MOCK_CITIES.filter((c) => c.name.toLowerCase().includes(q.toLowerCase())).slice(0, 5);
  }
  const url = `https://api.openweathermap.org/geo/1.0/direct?q=${encodeURIComponent(q)}&limit=5&appid=${OW_KEY}`;
  return fetchWithRetry(url);
}

async function fetchWeatherByCoords(lat, lon) {
  if (USE_MOCK) return mockWeatherForCity(`${lat.toFixed(2)},${lon.toFixed(2)}`);
  const url = `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&appid=${OW_KEY}`;
  return fetchWithRetry(url);
}

async function fetchWeatherByCity(q) {
  if (USE_MOCK) return mockWeatherForCity(q);
  const url = `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(q)}&appid=${OW_KEY}`;
  return fetchWithRetry(url);
}

// -------------------------
// Context for App State
// -------------------------
const AppContext = createContext(null);

function AppProvider({ children }) {
  const [history, setHistory] = useState([]); // [{label, query}]
  const [theme, setTheme] = useState(() => (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? "dark" : "light"));
  const [current, setCurrent] = useState({ loading: false, error: null, data: null });

  // theme side-effect
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") root.classList.add("dark");
    else root.classList.remove("dark");
  }, [theme]);

  const pushHistory = useCallback((label) => {
    setHistory((prev) => {
      const next = [label, ...prev.filter((x) => x !== label)].slice(0, 5);
      return next;
    });
  }, []);

  const value = useMemo(() => ({ history, pushHistory, theme, setTheme, current, setCurrent }), [history, pushHistory, theme, current]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}

// -------------------------
// Components
// -------------------------
function ThemeToggle() {
  const { theme, setTheme } = useApp();
  return (
    <button
      aria-label="Toggle theme"
      onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
      className="p-2 rounded-2xl border text-sm flex items-center gap-2 shadow-sm hover:shadow transition"
    >
      {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
      <span className="hidden sm:inline">{theme === "dark" ? "Light" : "Dark"} mode</span>
    </button>
  );
}

function Header() {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex items-center gap-2">
        <ThermometerSun />
        <h1 className="text-2xl sm:text-3xl font-bold">Weather-Based Outfit Recommender</h1>
      </div>
      <ThemeToggle />
    </div>
  );
}

function SearchBar({ onSelectSuggestion, onSearch }) {
  const [q, setQ] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const debRef = useRef(null);

  const runSuggest = useCallback(async (query) => {
    if (!query || query.length < 2) {
      setSuggestions([]);
      return;
    }
    try {
      setLoading(true);
      setError(null);
      const results = await geocodeCity(query);
      const items = (results || []).map((r) => ({
        label: r.name + (r.state ? ", " + r.state : "") + (r.country ? ", " + r.country : ""),
        lat: r.lat,
        lon: r.lon,
      }));
      setSuggestions(items);
    } catch (e) {
      setError("Suggestions unavailable");
    } finally {
      setLoading(false);
    }
  }, []);

  const onChange = (e) => {
    const val = e.target.value;
    setQ(val);
    if (debRef.current) clearTimeout(debRef.current);
    debRef.current = setTimeout(() => runSuggest(val), 350);
  };

  const submit = (e) => {
    e.preventDefault();
    if (!q.trim()) return;
    onSearch(q.trim());
  };

  return (
    <div className="relative">
      <form onSubmit={submit} className="flex items-stretch gap-2">
        <div className="flex-1 relative">
          <input
            value={q}
            onChange={onChange}
            placeholder="Enter a city (e.g., Hyderabad)"
            className="w-full rounded-2xl border px-4 py-3 pr-10 bg-white/70 dark:bg-zinc-900/70 backdrop-blur outline-none focus:ring-2 focus:ring-blue-500"
          />
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 opacity-50" size={18} />
        </div>
        <button type="submit" className="px-4 py-3 rounded-2xl bg-blue-600 text-white font-medium shadow hover:shadow-md active:scale-[.98]">
          Search
        </button>
      </form>
      <AnimatePresence>
        {suggestions.length > 0 && (
          <motion.ul
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="absolute z-10 mt-2 w-full rounded-2xl border bg-white dark:bg-zinc-900 shadow-lg overflow-hidden"
          >
            {suggestions.map((s, idx) => (
              <li
                key={idx}
                className="px-3 py-2 hover:bg-blue-50 dark:hover:bg-zinc-800 cursor-pointer text-sm"
                onClick={() => {
                  setQ(s.label);
                  setSuggestions([]);
                  onSelectSuggestion(s);
                }}
              >
                <div className="flex items-center gap-2"><MapPin size={16} /> {s.label}</div>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
      {loading && <div className="text-xs mt-1 opacity-70">Searching…</div>}
      {error && <div className="text-xs mt-1 text-red-600 flex items-center gap-1"><AlertTriangle size={14}/> {error}</div>}
    </div>
  );
}

function HistoryList({ onPick }) {
  const { history } = useApp();
  if (!history.length) return null;
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <div className="flex items-center gap-1 opacity-70 text-sm"><HistoryIcon size={16}/> Recent:</div>
      {history.map((h, i) => (
        <button key={i} onClick={() => onPick(h)} className="px-3 py-1 rounded-full border text-sm hover:bg-blue-50 dark:hover:bg-zinc-800">
          {h}
        </button>
      ))}
    </div>
  );
}

function WeatherCard({ data }) {
  const tempC = kelvinToCelsius(data.main.temp);
  const tempF = Math.round(cToF(tempC));
  const conditionMain = data.weather?.[0]?.main || "";
  const advice = getOutfitAdvice({ tempC, conditionMain, wind: Math.round((data.wind?.speed || 0) * 3.6), humidity: data.main?.humidity });

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="rounded-3xl border p-5 bg-white/70 dark:bg-zinc-900/70 backdrop-blur shadow"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="text-xl font-semibold">{data.name}{data.sys?.country ? `, ${data.sys.country}` : ""}</div>
          <div className="text-4xl sm:text-5xl font-bold mt-1">{tempC}°C <span className="text-base font-medium opacity-60">/ {tempF}°F</span></div>
          <div className="mt-1 opacity-80">{titleCase(data.weather?.[0]?.description || conditionMain)}</div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm w-full sm:w-auto">
          <div className="rounded-2xl border p-3 flex items-center gap-2"><Wind size={18}/> <div><div className="opacity-60">Wind</div><div className="font-medium">{Math.round((data.wind?.speed || 0) * 3.6)} km/h {data.wind?.deg != null ? degToCardinal(data.wind.deg) : ""}</div></div></div>
          <div className="rounded-2xl border p-3 flex items-center gap-2"><Droplets size={18}/> <div><div className="opacity-60">Humidity</div><div className="font-medium">{data.main?.humidity}%</div></div></div>
          <div className="rounded-2xl border p-3 flex items-center gap-2"><Umbrella size={18}/> <div><div className="opacity-60">Condition</div><div className="font-medium">{conditionMain}</div></div></div>
          <div className="rounded-2xl border p-3 flex items-center gap-2"><ThermometerSun size={18}/> <div><div className="opacity-60">Feels</div><div className="font-medium">{tempC}°C</div></div></div>
        </div>
      </div>

      <div className="mt-4">
        <div className="text-sm opacity-70 mb-1">Outfit recommendations</div>
        <ul className="list-disc pl-6 space-y-1">
          {advice.map((a, idx) => (
            <li key={idx} className="text-sm">{a}</li>
          ))}
        </ul>
      </div>
    </motion.div>
  );
}

function ErrorBanner({ message, onRetry }) {
  if (!message) return null;
  return (
    <div className="rounded-2xl border border-red-300 bg-red-50 dark:bg-red-900/20 p-3 text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2"><AlertTriangle size={18}/> <span className="text-sm">{message}</span></div>
      {onRetry && (
        <button onClick={onRetry} className="text-sm px-3 py-1 rounded-full border border-red-300 hover:bg-red-100 dark:hover:bg-red-900/30 flex items-center gap-1">
          <RefreshCcw size={16}/> Retry
        </button>
      )}
    </div>
  );
}

function FooterNote() {
  return (
    <div className="text-xs opacity-60 text-center mt-8">
      {USE_MOCK ? (
        <span>Running in <b>Mock Mode</b> — add <code>VITE_OPENWEATHER_API_KEY</code> to use live data.</span>
      ) : (
        <span>Powered by OpenWeatherMap</span>
      )}
    </div>
  );
}

// -------------------------
// Main App
// -------------------------
export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}

function Shell() {
  const { setCurrent, pushHistory, current } = useApp();

  const handleSearch = useCallback(async (queryOrLabel) => {
    const label = typeof queryOrLabel === "string" ? queryOrLabel : queryOrLabel?.label;
    const coords = typeof queryOrLabel === "object" && queryOrLabel?.lat != null ? { lat: queryOrLabel.lat, lon: queryOrLabel.lon } : null;

    if (!label) return;
    setCurrent({ loading: true, error: null, data: null });

    try {
      let data;
      if (coords) data = await fetchWeatherByCoords(coords.lat, coords.lon);
      else data = await fetchWeatherByCity(label);

      // basic validation
      if (!data || (!USE_MOCK && !data.weather)) throw new Error("No data returned");

      pushHistory(data.name || label);
      setCurrent({ loading: false, error: null, data });
    } catch (e) {
      setCurrent({ loading: false, error: `Could not fetch weather for "${label}".`, data: null });
    }
  }, [pushHistory, setCurrent]);

  const retry = useCallback(() => {
    if (!current.error) return;
    // naive retry: attempt last history item or do nothing
    const last = (window?.lastQueryLabelRef ||= { v: null }).v;
    if (last) handleSearch(last);
  }, [current.error, handleSearch]);

  // Persist last query label for retry (simple ref on window)
  useEffect(() => {
    if (current?.data?.name) {
      (window.lastQueryLabelRef ||= { v: null }).v = current.data.name;
    }
  }, [current?.data?.name]);

  return (
    <div className="min-h-screen bg-gradient-to-b from-blue-50 to-white dark:from-zinc-950 dark:to-zinc-900 text-zinc-900 dark:text-zinc-100">
      <div className="max-w-3xl mx-auto p-4 sm:p-8">
        <Header />

        <div className="mt-6 space-y-4">
          <SearchBar onSelectSuggestion={handleSearch} onSearch={handleSearch} />
          <HistoryList onPick={handleSearch} />
          <ErrorBanner message={current.error} onRetry={retry} />
          <AnimatePresence mode="popLayout">
            {current.loading && (
              <motion.div
                key="loading"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="rounded-3xl border p-5 text-sm opacity-80"
              >
                Fetching weather…
              </motion.div>
            )}
            {current.data && <WeatherCard key={current.data.name + "-card"} data={current.data} />}
          </AnimatePresence>
        </div>

        <FooterNote />
      </div>
    </div>
  );
}
