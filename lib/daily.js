'use strict';
// Météo (Open-Meteo) et recette du monde (TheMealDB).
const { get, cached } = require('./http');

async function geocode(name) {
  const j = await (await get(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(String(name).slice(0, 80))}&count=1&language=fr&format=json`)).json();
  const r = j.results?.[0];
  if (!r) throw Object.assign(new Error('Ville introuvable'), { status: 404 });
  return { name: r.name, lat: r.latitude, lon: r.longitude };
}

async function weather({ name, lat, lon }) {
  const { value } = await cached(`w:${lat}:${lon}`, 20 * 60e3, async () => {
    const j = await (await get(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=1`)).json();
    return { temp: j.current.temperature_2m, code: j.current.weather_code, max: j.daily.temperature_2m_max[0], min: j.daily.temperature_2m_min[0], rain: j.daily.precipitation_probability_max[0] };
  });
  return { name, ...value };
}

async function worldRecipe() {
  const m = (await (await get('https://www.themealdb.com/api/json/v1/1/random.php')).json()).meals?.[0];
  if (!m) throw new Error('Pas de recette reçue');
  const ingredients = [];
  for (let i = 1; i <= 20; i++) if (m['strIngredient' + i]?.trim()) ingredients.push(`${(m['strMeasure' + i] || '').trim()} ${m['strIngredient' + i].trim()}`.trim());
  return { name: m.strMeal, area: m.strArea, image: m.strMealThumb, ingredients, steps: m.strInstructions.split(/\r?\n+/).map((s) => s.trim()).filter((s) => s.length > 8) };
}

module.exports = { geocode, weather, worldRecipe };
