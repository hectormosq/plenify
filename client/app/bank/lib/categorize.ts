import { Categories } from "@app/models/categories";

/**
 * Keyword rules → existing category *names* (resolved to ids at runtime, so
 * the existing categories stay the single source of truth). First match wins,
 * so more specific rules go first. Keywords match whole words on text that is
 * lowercased and stripped of accents.
 */
export const KEYWORD_RULES: { category: string; keywords: string[] }[] = [
  { category: "Trabajo", keywords: ["nomina", "salario", "payroll"] },
  { category: "Hipoteca", keywords: ["hipoteca", "prestamo hipotecario"] },
  { category: "Alquiler", keywords: ["alquiler"] },
  { category: "Comunidad", keywords: ["comunidad de propietarios", "comunidad prop", "cdad prop"] },
  { category: "Seguros", keywords: ["seguro", "seguros", "mapfre", "mutua", "axa", "allianz", "sanitas", "adeslas", "linea directa"] },
  { category: "Prestamos", keywords: ["prestamo", "financiacion", "cuota prestamo"] },
  { category: "Supermercado", keywords: ["supermercado", "mercadona", "carrefour", "lidl", "aldi", "eroski", "alcampo", "consum", "hipercor", "ahorramas", "bonpreu", "gadis", "froiz"] },
  { category: "Farmacia", keywords: ["farmacia"] },
  { category: "Salud", keywords: ["clinica", "dentista", "dental", "hospital", "medico", "fisioterapia", "optica"] },
  { category: "Combustible", keywords: ["gasolinera", "repsol", "cepsa", "galp", "bp", "shell", "petronor", "plenoil", "ballenoil"] },
  { category: "Parking", keywords: ["parking", "aparcamiento", "telpark", "empark", "saba"] },
  { category: "Transporte", keywords: ["renfe", "metro", "emt", "uber", "cabify", "taxi", "alsa", "bicimad", "peaje", "autopista"] },
  { category: "Viajes", keywords: ["ryanair", "vueling", "iberia", "booking", "airbnb", "hotel", "easyjet"] },
  { category: "Restaurantes", keywords: ["restaurante", "bar", "cafeteria", "glovo", "just eat", "uber eats", "burger", "mcdonalds", "telepizza", "dominos", "starbucks"] },
  { category: "Videojuegos", keywords: ["steam", "playstation", "nintendo", "xbox"] },
  { category: "Servicios", keywords: ["luz", "iberdrola", "endesa", "naturgy", "electrica", "agua", "movistar", "vodafone", "orange", "digi", "fibra", "netflix", "spotify", "hbo", "disney"] },
  { category: "Tecnologia", keywords: ["apple", "mediamarkt", "media markt", "pccomponentes"] },
  { category: "Ropa", keywords: ["zara", "primark", "mango", "pull bear", "bershka", "decathlon", "h m"] },
  { category: "Ocio", keywords: ["cine", "cines", "teatro", "entradas", "ticketmaster"] },
  { category: "Compras", keywords: ["amazon", "aliexpress", "el corte ingles", "ikea"] },
];

export const normalizeText = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export type Categorizer = (text: string) => string;

/** Builds a categorizer bound to the categories currently available. */
export function createCategorizer(categories: Categories): Categorizer {
  const idByName = new Map(
    Object.entries(categories).map(([id, c]) => [normalizeText(c.name), id])
  );
  const compiled = KEYWORD_RULES.flatMap(({ category, keywords }) => {
    const id = idByName.get(normalizeText(category));
    if (!id) return [];
    const pattern = keywords.map((k) => normalizeText(k).replace(/ /g, "\\s+")).join("|");
    return [{ id, re: new RegExp(`(?:^|\\s)(?:${pattern})(?:\\s|$)`) }];
  });

  return (text) => {
    const normalized = normalizeText(text);
    return compiled.find(({ re }) => re.test(normalized))?.id ?? "";
  };
}
