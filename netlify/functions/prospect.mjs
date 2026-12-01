import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const BOT_NAME = "ProspectorBot";
const MAX_RESULTS = 8;
const MAX_HTML_BYTES = 1200000;
const MAX_ROBOTS_BYTES = 160000;
const USER_AGENT = "ProspectorBot/1.0 (+https://github.com/ytheprogrammer/prospector)";

function readSecret(name) {
  try {
    const value = globalThis.Netlify?.env?.get?.(name);
    if (value) return value;
  } catch (_) {}
  return process.env[name] || "";
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

function isPrivateIPv4(address) {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b] = parts;
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19 || b === 51)) ||
    (a === 203 && b === 0);
}

function isPrivateAddress(address) {
  const normalized = String(address).toLowerCase().split("%")[0];
  const version = isIP(normalized);
  if (version === 4) return isPrivateIPv4(normalized);
  if (version !== 6) return true;
  if (normalized.startsWith("::ffff:")) {
    const mapped = normalized.slice(7);
    return isIP(mapped) === 4 ? isPrivateIPv4(mapped) : true;
  }
  if (!/^[23]/.test(normalized) || normalized.startsWith("2001:db8:")) return true;
  return false;
}

async function assertPublicUrl(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch (_) { throw new Error("URL inválida."); }
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Somente URLs HTTP ou HTTPS são aceitas.");
  if (url.username || url.password) throw new Error("URLs com credenciais não são aceitas.");
  if (url.port && !["80", "443"].includes(url.port)) throw new Error("Porta não permitida.");
  const host = url.hostname.toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Endereço local não permitido.");
  }
  let addresses;
  if (isIP(host)) addresses = [{ address: host }];
  else {
    try { addresses = await lookup(host, { all: true, verbatim: true }); }
    catch (_) { throw new Error("Não foi possível localizar o servidor do site."); }
  }
  if (!addresses.length || addresses.some((item) => isPrivateAddress(item.address))) {
    throw new Error("O endereço não é um servidor público permitido.");
  }
  return url;
}

async function readBodyLimited(response, maxBytes) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error("Página excedeu o limite de leitura.");
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

async function fetchPublic(urlInput, maxBytes) {
  let current = await assertPublicUrl(urlInput);
  const originalHost = current.hostname;
  for (let hop = 0; hop <= 3; hop++) {
    await assertPublicUrl(current.href);
    const response = await fetch(current.href, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
      headers: {
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.2"
      }
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location || hop === 3) throw new Error("Redirecionamento inválido ou excessivo.");
      const next = new URL(location, current);
      if (next.hostname !== originalHost) throw new Error("Redirecionamento para outro domínio bloqueado.");
      current = next;
      continue;
    }
    const type = (response.headers.get("content-type") || "").toLowerCase();
    const length = Number(response.headers.get("content-length") || 0);
    if (length && length > maxBytes) throw new Error("Página excede o limite de tamanho.");
    if (!response.ok) return { ok: false, status: response.status, url: current.href, type, text: "" };
    return { ok: true, status: response.status, url: current.href, type, text: await readBodyLimited(response, maxBytes) };
  }
  throw new Error("Não foi possível acessar a página.");
}

function robotsPatternMatches(pattern, path) {
  if (!pattern) return false;
  const escaped = pattern.replace(/[.+?^$()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  try { return new RegExp("^" + escaped).test(path); } catch (_) { return false; }
}

function isAllowedByRobots(robotsText, targetUrl) {
  const groups = [];
  let current = null;
  for (const rawLine of robotsText.split(/\r?\n/)) {
    const line = rawLine.split("#")[0].trim();
    if (!line || !line.includes(":")) continue;
    const index = line.indexOf(":");
    const directive = line.slice(0, index).trim().toLowerCase();
    const value = line.slice(index + 1).trim();
    if (directive === "user-agent") {
      if (!current || current.hasRules) {
        current = { agents: [], rules: [], hasRules: false };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
    } else if (current && (directive === "disallow" || directive === "allow")) {
      current.hasRules = true;
      if (value) current.rules.push({ directive, value });
    }
  }
  const applicable = groups.filter((group) => group.agents.some((agent) =>
    agent === "*" || BOT_NAME.toLowerCase().includes(agent)
  ));
  const rules = applicable.flatMap((group) => group.rules);
  const path = targetUrl.pathname + targetUrl.search;
  const matches = rules.filter((rule) => robotsPatternMatches(rule.value, path));
  if (!matches.length) return true;
  matches.sort((a, b) => b.value.length - a.value.length);
  return matches[0].directive === "allow";
}

async function checkRobots(url) {
  try {
    const response = await fetchPublic(new URL("/robots.txt", url.origin).href, MAX_ROBOTS_BYTES);
    if (!response.ok) return response.status === 404;
    return isAllowedByRobots(response.text, url);
  } catch (_) {
    return false;
  }
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff)));
}

function getMeta(html, key, attr = "name") {
  const escaped = key.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
  const pattern = new RegExp("<meta\\b(?=[^>]*\\b" + attr + "\\s*=\\s*['\"]" + escaped + "['\"])[^>]*\\bcontent\\s*=\\s*['\"]([^'\"]*)['\"][^>]*>", "i");
  const match = html.match(pattern);
  return match ? decodeEntities(match[1]).trim() : "";
}

function collectJsonLd(html) {
  const entities = [];
  const blocks = html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  function walk(value) {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) { value.forEach(walk); return; }
    entities.push(value);
    ["@graph", "itemListElement", "mainEntity", "publisher", "provider"].forEach((key) => {
      if (value[key]) walk(value[key]);
    });
  }
  for (const block of blocks) {
    try { walk(JSON.parse(decodeEntities(block[1]))); } catch (_) {}
  }
  return entities;
}

function schemaAddress(entity) {
  const address = entity?.address;
  if (!address) return "";
  if (typeof address === "string") return address;
  return [address.streetAddress, address.addressLocality, address.addressRegion, address.postalCode].filter(Boolean).join(", ");
}

function safeExternalUrl(raw, base) {
  try {
    const url = new URL(raw, base);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return "";
    return url.href;
  } catch (_) { return ""; }
}

function extractSocialLinks(html, baseUrl) {
  const output = { instagram: "", facebook: "", linkedin: "" };
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    const href = safeExternalUrl(decodeEntities(match[1]), baseUrl);
    if (!href) continue;
    const url = new URL(href);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "instagram.com" && !output.instagram && !/^\/(p|reel|stories|explore)\b/i.test(url.pathname)) output.instagram = url.origin + url.pathname.replace(/\/$/, "");
    if ((host === "facebook.com" || host === "fb.com") && !output.facebook) output.facebook = url.origin + url.pathname;
    if (host === "linkedin.com" && !output.linkedin) output.linkedin = url.origin + url.pathname;
  }
  return output;
}

function extractContact(html, baseUrl) {
  const entities = collectJsonLd(html);
  const businessEntity = entities.find((entity) => {
    const types = Array.isArray(entity["@type"]) ? entity["@type"] : [entity["@type"] || ""];
    return types.some((type) => /Organization|LocalBusiness|Store|ProfessionalService|MedicalBusiness|Dentist|HealthAndBeautyBusiness|Restaurant|AutomotiveBusiness/i.test(String(type)));
  }) || entities.find((entity) => entity.name);
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeEntities(titleMatch[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() : "";
  const name = decodeEntities(businessEntity?.name || getMeta(html, "og:site_name", "property") || getMeta(html, "application-name") || title)
    .replace(/\s+/g, " ").slice(0, 140);
  const description = getMeta(html, "description") || getMeta(html, "og:description", "property");
  const cleanHtml = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");
  const visibleText = decodeEntities(cleanHtml.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");

  const phoneCandidates = [];
  if (businessEntity?.telephone) phoneCandidates.push(String(businessEntity.telephone));
  phoneCandidates.push(...Array.from(html.matchAll(/href\s*=\s*["']tel:([^"']+)["']/gi), (match) => decodeEntities(match[1])));
  phoneCandidates.push(...(visibleText.match(/(?:\+?55[\s.-]?)?(?:\(?\d{2}\)?[\s.-]?)?(?:9\d{4}|\d{4})[\s.-]?\d{4}/g) || []));
  const phone = Array.from(new Set(phoneCandidates.map((item) => item.replace(/[^\d+]/g, "")))
    .filter((item) => item.replace(/\D/g, "").length >= 10 && item.replace(/\D/g, "").length <= 13))[0] || "";

  const emailCandidates = [];
  if (businessEntity?.email) emailCandidates.push(String(businessEntity.email));
  emailCandidates.push(...Array.from(html.matchAll(/href\s*=\s*["']mailto:([^"'?]+)[^"']*["']/gi), (match) => decodeEntities(match[1])));
  emailCandidates.push(...(visibleText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []));
  const genericLocal = /^(contato|contact|comercial|vendas|atendimento|sac|info|faleconosco|recepcao|agendamento|reservas|orcamento|marketing|administrativo|suporte|loja|office|hello|service)$/i;
  const email = Array.from(new Set(emailCandidates.map((item) => item.trim().replace(/^mailto:/i, "").toLowerCase())
    .filter((item) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item) && genericLocal.test(item.split("@")[0].split("+")[0]))))[0] || "";
  const social = extractSocialLinks(html, baseUrl);
  const address = schemaAddress(businessEntity);
  const hasViewport = /<meta\b[^>]*name\s*=\s*["']viewport["']/i.test(html);
  return { name, description: description.slice(0, 360), phone, email, address, social, hasViewport };
}

function findContactPage(html, pageUrl) {
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = safeExternalUrl(decodeEntities(match[1]), pageUrl);
    if (!href) continue;
    const target = new URL(href);
    if (target.origin !== new URL(pageUrl).origin) continue;
    const label = decodeEntities(match[2].replace(/<[^>]+>/g, " ")).toLowerCase();
    const hint = (label + " " + target.pathname).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (/contato|contact|fale-conosco|faleconosco|atendimento|sobre|about/.test(hint)) {
      target.hash = "";
      return target.href;
    }
  }
  return "";
}

async function fetchBusinessPage(rawUrl) {
  const seed = await assertPublicUrl(rawUrl);
  if (!await checkRobots(seed)) return { skipped: true, reason: "robots.txt não autoriza a coleta desta página." };
  const page = await fetchPublic(seed.href, MAX_HTML_BYTES);
  if (!page.ok) return { skipped: true, reason: "Página indisponível (HTTP " + page.status + ")." };
  if (!/text\/html|application\/xhtml\+xml/i.test(page.type)) return { skipped: true, reason: "O endereço não retornou HTML público." };

  let data = extractContact(page.text, page.url);
  const contactUrl = findContactPage(page.text, page.url);
  if (contactUrl) {
    try {
      const target = await assertPublicUrl(contactUrl);
      if (await checkRobots(target)) {
        const contactPage = await fetchPublic(target.href, MAX_HTML_BYTES);
        if (contactPage.ok && /text\/html|application\/xhtml\+xml/i.test(contactPage.type)) {
          const extra = extractContact(contactPage.text, contactPage.url);
          data = {
            name: data.name || extra.name, description: data.description || extra.description,
            phone: data.phone || extra.phone, email: data.email || extra.email,
            address: data.address || extra.address,
            social: {
              instagram: data.social.instagram || extra.social.instagram,
              facebook: data.social.facebook || extra.social.facebook,
              linkedin: data.social.linkedin || extra.social.linkedin
            },
            hasViewport: data.hasViewport || extra.hasViewport
          };
        }
      }
    } catch (_) {}
  }

  const source = new URL(page.url);
  const name = (data.name || source.hostname.replace(/^www\./, "").split(".")[0]).replace(/\s+/g, " ").trim().slice(0, 140);
  const notes = [
    data.description ? "Descrição pública: " + data.description : "",
    data.address ? "Endereço publicado: " + data.address : "",
    data.hasViewport ? "Meta viewport detectada." : "Meta viewport não detectada; revisar visualização em celular.",
    data.social.instagram ? "Instagram vinculado no site oficial." : "Instagram não identificado no site (não significa que não exista).",
    data.social.facebook ? "Facebook vinculado no site oficial." : ""
  ].filter(Boolean).join("\n");
  return {
    name, website: source.origin, sourceUrl: page.url, phone: data.phone, email: data.email,
    instagram: data.social.instagram, facebook: data.social.facebook, linkedin: data.social.linkedin,
    address: data.address, description: data.description, hasViewport: data.hasViewport,
    notes, collectedAt: new Date().toISOString(), source: "site público"
  };
}

function isSocialOrSearchHost(host) {
  const blocked = [
    "instagram.com", "facebook.com", "fb.com", "linkedin.com", "tiktok.com",
    "youtube.com", "youtu.be", "twitter.com", "x.com", "pinterest.com",
    "google.com", "google.com.br", "bing.com", "search.brave.com",
    "wa.me", "whatsapp.com", "linktr.ee", "linktree.com"
  ];
  const normalized = host.toLowerCase().replace(/^www\./, "");
  return blocked.some((domain) => normalized === domain || normalized.endsWith("." + domain));
}

async function discoverUrls(query, city, state, limit, apiKey) {
  const location = [city, state, "Brasil"].filter(Boolean).join(" ");
  const searchQuery = [query, location, "empresa telefone contato"].filter(Boolean).join(" ");
  const params = new URLSearchParams({
    q: searchQuery, count: String(Math.min(20, Math.max(10, limit * 2))),
    country: "BR", search_lang: "pt-br", text_decorations: "false", extra_snippets: "false"
  });
  const response = await fetch("https://api.search.brave.com/res/v1/web/search?" + params.toString(), {
    headers: { "X-Subscription-Token": apiKey, "Accept": "application/json" },
    signal: AbortSignal.timeout(8000)
  });
  if (response.status === 401 || response.status === 403) throw new Error("A chave da Brave Search API é inválida ou não tem acesso.");
  if (response.status === 429) throw new Error("Limite da Brave Search API atingido. Aguarde antes de pesquisar novamente.");
  if (!response.ok) throw new Error("A busca externa retornou HTTP " + response.status + ".");
  const payload = await response.json();
  const results = Array.isArray(payload?.web?.results) ? payload.web.results : [];
  const urls = [];
  const seen = new Set();
  for (const item of results) {
    if (!item?.url) continue;
    try {
      const url = new URL(item.url);
      if (!["http:", "https:"].includes(url.protocol) || isSocialOrSearchHost(url.hostname)) continue;
      const host = url.hostname.toLowerCase().replace(/^www\./, "");
      if (seen.has(host)) continue;
      seen.add(host);
      // Search titles/snippets are not stored. Only the linked source page is crawled.
      urls.push(url.href);
      if (urls.length >= limit) break;
    } catch (_) {}
  }
  return urls;
}

async function mapLimited(items, concurrency, worker) {
  const output = new Array(items.length);
  let next = 0;
  async function run() {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      try { output[index] = await worker(items[index]); }
      catch (error) { output[index] = { skipped: true, reason: error?.message || "Falha ao acessar a página." }; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, run));
  return output;
}

export default async (request) => {
  if (request.method === "GET") {
    return jsonResponse({
      ok: true, configured: Boolean(readSecret("BRAVE_SEARCH_API_KEY")),
      directUrlCrawling: true, provider: "Brave Search API + crawler próprio"
    });
  }
  if (request.method !== "POST") return jsonResponse({ error: "Método não permitido." }, 405);

  let body;
  try { body = await request.json(); }
  catch (_) { return jsonResponse({ error: "Envie um corpo JSON válido." }, 400); }

  const query = String(body?.query || "").trim().slice(0, 140);
  const city = String(body?.city || "").trim().slice(0, 100);
  const state = String(body?.state || "").trim().slice(0, 30);
  const limit = Math.min(MAX_RESULTS, Math.max(1, Number.parseInt(body?.limit, 10) || 6));
  const directUrls = Array.isArray(body?.urls)
    ? body.urls.map((value) => String(value || "").trim()).filter(Boolean).slice(0, MAX_RESULTS)
    : [];
  if (!directUrls.length && !query) return jsonResponse({ error: "Informe um segmento ou pelo menos uma URL pública." }, 400);

  try {
    let candidateUrls = directUrls;
    let discovery = "URLs informadas manualmente";
    if (!candidateUrls.length) {
      const apiKey = readSecret("BRAVE_SEARCH_API_KEY");
      if (!apiKey) return jsonResponse({
        error: "Configure BRAVE_SEARCH_API_KEY nas variáveis de ambiente do Netlify para ativar a descoberta automática. Você também pode testar colando URLs públicas no campo de URLs."
      }, 503);
      candidateUrls = await discoverUrls(query, city, state, limit, apiKey);
      discovery = "Brave Search API";
    }
    if (!candidateUrls.length) {
      return jsonResponse({
        ok: true, results: [], totalFound: 0,
        message: "A busca não encontrou páginas públicas para rastrear. Tente outro termo ou informe URLs de sites/diretórios públicos."
      });
    }

    const scraped = await mapLimited(candidateUrls, 3, fetchBusinessPage);
    const results = [];
    const skipped = [];
    const seen = new Set();
    for (let index = 0; index < scraped.length; index++) {
      const item = scraped[index];
      if (!item || item.skipped) {
        if (item?.reason) skipped.push({ url: candidateUrls[index], reason: item.reason });
        continue;
      }
      const domain = new URL(item.website).hostname.replace(/^www\./, "");
      if (seen.has(domain)) continue;
      seen.add(domain);
      results.push(item);
    }

    return jsonResponse({
      ok: true, provider: discovery, query: query || null,
      location: [city, state].filter(Boolean).join(" / "),
      candidateCount: candidateUrls.length, pagesSkipped: skipped.length,
      totalFound: results.length, results, skipped: skipped.slice(0, 8),
      notice: "Dados extraídos dos sites públicos visitados. Revise os contatos antes de cadastrar."
    });
  } catch (error) {
    return jsonResponse({ error: error?.message || "Erro inesperado na prospecção." }, 502);
  }
};

export const config = {
  rateLimit: { action: "rate_limit", aggregateBy: "ip", windowSize: 60, windowLimit: 8 }
};
