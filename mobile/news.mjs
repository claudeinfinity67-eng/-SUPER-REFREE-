function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function getLocalDayKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function filterArticlesForDay(articles, day = new Date()) {
  const dayKey = getLocalDayKey(day);
  return articles.filter((article) => {
    if (!article.publishedAt) return true;
    const publishedDate = new Date(article.publishedAt);
    return Number.isNaN(publishedDate.getTime())
      || getLocalDayKey(publishedDate) === dayKey;
  });
}

function articleUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
}

function decodeXml(value) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function xmlTag(xml, name) {
  const match = xml.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}>`, "i"));
  return match ? decodeXml(match[1]) : "";
}

export function normalizeEuronewsFeed(xml) {
  if (typeof xml !== "string" || !/<rss\b/i.test(xml)) {
    throw new Error("Le flux Euronews n’a pas le format RSS attendu.");
  }

  return [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)]
    .map(([item], index) => {
      const image = item.match(/<media:content\b[^>]*\burl=["']([^"']+)["'][^>]*\/?>/i);
      const url = articleUrl(xmlTag(item, "link"));
      const title = xmlTag(item, "title");
      return {
        id: xmlTag(item, "guid") || url || `${title}-${index}`,
        title,
        summary: xmlTag(item, "description"),
        source: "Euronews",
        publishedAt: xmlTag(item, "pubDate"),
        imageUrl: image ? articleUrl(decodeXml(image[1])) : "",
        url,
      };
    })
    .filter((item) => item.title && item.url);
}

export function normalizeNewsResponse(payload) {
  const items = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.articles)
      ? payload.articles
      : null;

  if (!items) {
    throw new Error("Le format de réponse de l’API doit être une liste ou contenir un tableau « articles ».");
  }

  return items
    .map((item, index) => {
      const url = articleUrl(text(item?.url));
      const title = text(item?.title);
      const source = typeof item?.source === "string"
        ? text(item.source)
        : text(item?.source?.name);
      return {
        id: text(item?.id) || url || `${title}-${index}`,
        title,
        summary: text(item?.summary) || text(item?.description),
        source,
        publishedAt: text(item?.publishedAt) || text(item?.published_at),
        imageUrl: articleUrl(text(item?.imageUrl) || text(item?.image)),
        url,
      };
    })
    .filter((item) => item.title && item.url);
}

export async function fetchTodayNews(apiUrl, fetchImpl = fetch) {
  if (!apiUrl) return [];

  let response;
  try {
    response = await fetchImpl(apiUrl, {
      headers: { Accept: "application/json" },
    });
  } catch {
    throw new Error("Vérifiez votre connexion Internet et réessayez.");
  }

  if (!response.ok) {
    throw new Error(`Le service d’actualité a répondu avec le code ${response.status}.`);
  }

  let payload;
  try {
    const body = await response.text();
    if (response.headers?.get?.("content-type")?.includes("json") || /^[\s]*[[{]/.test(body)) {
      payload = normalizeNewsResponse(JSON.parse(body));
    } else {
      payload = normalizeEuronewsFeed(body);
    }
  } catch {
    throw new Error("La réponse du service d’actualité est illisible ou dans un format inattendu.");
  }

  return payload;
}
