import type { Plugin, PluginConnectionTestResult } from '../plugins';

export interface WeatherPluginConfig {
  defaultCity?: string;
}

const WEATHER_CODE_LABELS: Record<number, string> = {
  0: 'clear sky',
  1: 'mainly clear',
  2: 'partly cloudy',
  3: 'overcast',
  45: 'foggy',
  48: 'depositing rime fog',
  51: 'light drizzle',
  53: 'moderate drizzle',
  55: 'dense drizzle',
  61: 'slight rain',
  63: 'moderate rain',
  65: 'heavy rain',
  71: 'slight snow',
  73: 'moderate snow',
  75: 'heavy snow',
  80: 'rain showers',
  95: 'thunderstorm',
};

export function weatherPlugin(
  config: WeatherPluginConfig = {},
  fetcher: typeof fetch = fetch,
): Plugin {
  const defaultCity = config.defaultCity?.trim() || 'Berlin';

  async function geocode(city: string) {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`;
    const res = await fetcher(url);
    if (!res.ok) throw new Error(`Geocoding HTTP ${res.status}`);
    const data = (await res.json()) as {
      results?: Array<{ name: string; country?: string; latitude: number; longitude: number }>;
    };
    const hit = data.results?.[0];
    if (!hit) throw new Error(`City not found: ${city}`);
    return hit;
  }

  return {
    manifest: {
      id: 'weather',
      name: 'Weather',
      description: 'Get current weather and forecasts via Open-Meteo (no API key required).',
      version: '1.0.0',
      config: [],
      secrets: [],
      configFields: [
        {
          name: 'defaultCity',
          required: false,
          default: 'Berlin',
          description: 'Fallback city when no location is specified',
        },
      ],
      secretFields: [],
      tools: [
        {
          name: 'get_forecast',
          description: 'Get current weather and forecast for a city.',
          inputSchema: {
            type: 'object',
            properties: {
              location: { type: 'string', description: 'City name (e.g. Berlin)' },
              when: { type: 'string', description: 'Timeframe (today, tomorrow, this weekend)' },
            },
          },
        },
      ],
    },
    async testConnection(): Promise<PluginConnectionTestResult> {
      const started = Date.now();
      const hit = await geocode(defaultCity);
      return {
        ok: true,
        message: `Connected to Open-Meteo (${hit.name})`,
        latencyMs: Date.now() - started,
      };
    },
    async execute(name, args) {
      if (name !== 'get_forecast') throw new Error(`Unknown tool: ${name}`);
      const location = String(args.location ?? '').trim() || defaultCity;
      const when = String(args.when ?? 'today').trim() || 'today';
      const hit = await geocode(location);
      const forecastUrl =
        `https://api.open-meteo.com/v1/forecast?latitude=${hit.latitude}&longitude=${hit.longitude}` +
        `&current=temperature_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,weather_code&forecast_days=3&timezone=auto`;
      const res = await fetcher(forecastUrl);
      if (!res.ok) throw new Error(`Weather HTTP ${res.status}`);
      const data = (await res.json()) as {
        current?: { temperature_2m?: number; weather_code?: number; wind_speed_10m?: number };
        daily?: { temperature_2m_max?: number[]; temperature_2m_min?: number[]; weather_code?: number[] };
      };
      const isTomorrow = when.toLowerCase().includes('tomorrow') || when.toLowerCase().includes('morgen');
      if (isTomorrow && data.daily?.temperature_2m_max?.[1] != null) {
        const hi = data.daily.temperature_2m_max[1];
        const lo = data.daily.temperature_2m_min?.[1];
        const code = data.daily.weather_code?.[1] ?? 0;
        const condition = WEATHER_CODE_LABELS[code] ?? 'clear';
        return {
          location: hit.name,
          when,
          highC: hi,
          lowC: lo,
          condition,
          summary: `Tomorrow in ${hit.name}: ${condition}, ${lo != null ? `${lo}°C to ` : ''}${hi}°C.`,
        };
      }
      const temp = data.current?.temperature_2m;
      const code = data.current?.weather_code ?? 0;
      const condition = WEATHER_CODE_LABELS[code] ?? 'clear';
      return {
        location: hit.name,
        when,
        temperatureC: temp,
        windSpeedKmh: data.current?.wind_speed_10m,
        condition,
        summary: `In ${hit.name}: ${temp != null ? `${temp}°C` : 'unknown'} and ${condition}.`,
      };
    },
  };
}
