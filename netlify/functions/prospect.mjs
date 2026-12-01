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
  const output = { instagram: "", facebook: "", linkedin: "", tiktok: "", youtube: "" };
  const candidates = Array.from(html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/gi), (match) => match[1]);
  for (const entity of collectJsonLd(html)) {
    const sameAs = Array.isArray(entity.sameAs) ? entity.sameAs : entity.sameAs ? [entity.sameAs] : [];
    candidates.push(...sameAs.filter((value) => typeof value === "string"));
  }
  for (const raw of candidates) {
    const href = safeExternalUrl(decodeEntities(raw), baseUrl);
    if (!href) continue;
    const url = new URL(href);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "instagram.com" && !output.instagram && !/^\/(p|reel|stories|explore|accounts)\b/i.test(url.pathname)) output.instagram = url.origin + url.pathname.replace(/\/$/, "");
    if ((host === "facebook.com" || host === "fb.com") && !output.facebook) output.facebook = url.origin + url.pathname;
    if (host === "linkedin.com" && !output.linkedin) output.linkedin = url.origin + url.pathname;
    if (host === "tiktok.com" && !output.tiktok) output.tiktok = url.origin + url.pathname;
    if ((host === "youtube.com" || host === "youtu.be") && !output.youtube) output.youtube = url.origin + url.pathname;
  }
  return output;
}

function isValidNumericCnpj(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!/^\d{14}$/.test(digits) || /^(\d)\1{13}$/.test(digits)) return false;
  const check = (base, weights) => {
    const sum = base.split("").reduce((total, digit, index) => total + Number(digit) * weights[index], 0);
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  const first = check(digits.slice(0, 12), [5,4,3,2,9,8,7,6,5,4,3,2]);
  const second = check(digits.slice(0, 12) + first, [6,5,4,3,2,9,8,7,6,5,4,3,2]);
  return Number(digits[12]) === first && Number(digits[13]) === second;
}

function extractCnpj(html) {
  const matches = String(html || "").match(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g) || [];
  for (const match of matches) {
    const digits = match.replace(/\D/g, "");
    if (isValidNumericCnpj(digits)) return digits;
  }
  return "";
}

async function lookupCompanyRegistry(cnpj) {
  if (!isValidNumericCnpj(cnpj)) return null;
  try {
    const response = await fetch("https://brasilapi.com.br/api/cnpj/v1/" + encodeURIComponent(cnpj), {
      headers: { "Accept": "application/json", "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(4500)
    });
    if (!response.ok) return null;
    const data = await response.json();
    const statusLabels = { 1: "NULA", 2: "ATIVA", 3: "SUSPENSA", 4: "INAPTA", 8: "BAIXADA" };
    const phoneDigits = [data.ddd_telefone_1, data.ddd_telefone_2].find((value) => String(value || "").replace(/\D/g, "").length >= 10) || "";
    const address = [
      [data.descricao_tipo_de_logradouro, data.logradouro, data.numero].filter(Boolean).join(" "),
      data.complemento, data.bairro, data.municipio, data.uf, data.cep
    ].filter(Boolean).join(", ");
    return {
      cnpj: digitsOnly(cnpj),
      legalName: String(data.razao_social || "").slice(0, 180),
      tradeName: String(data.nome_fantasia || "").slice(0, 140),
      cnpjStatus: statusLabels[data.situacao_cadastral] || "NÃO INFORMADA",
      cnae: String(data.cnae_fiscal_descricao || "").slice(0, 220),
      registryAddress: address.slice(0, 300),
      registryPhone: String(phoneDigits),
      registryEmail: String(data.email || "").slice(0, 180),
      registrySource: "BrasilAPI / Minha Receita"
    };
  } catch (_) {
    return null;
  }
}

function digitsOnly(value) {
  return String(value || "").replace(/\D/g, "");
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
  const cnpj = extractCnpj(html);
  return { name, description: description.slice(0, 360), phone, email, address, social, hasViewport, cnpj };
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
              linkedin: data.social.linkedin || extra.social.linkedin,
              tiktok: data.social.tiktok || extra.social.tiktok,
              youtube: data.social.youtube || extra.social.youtube
            },
            cnpj: data.cnpj || extra.cnpj,
            hasViewport: data.hasViewport || extra.hasViewport
          };
        }
      }
    } catch (_) {}
  }

  const source = new URL(page.url);
  const name = (data.name || source.hostname.replace(/^www\./, "").split(".")[0]).replace(/\s+/g, " ").trim().slice(0, 140);
  const registry = data.cnpj ? await lookupCompanyRegistry(data.cnpj) : null;
  const notes = [
    data.description ? "Descrição pública: " + data.description : "",
    data.address ? "Endereço publicado: " + data.address : "",
    data.hasViewport ? "Meta viewport detectada." : "Meta viewport não detectada; revisar visualização em celular.",
    data.social.instagram ? "Instagram vinculado no site oficial." : "Instagram não identificado no site (não significa que não exista).",
    data.social.facebook ? "Facebook vinculado no site oficial." : "",
    data.social.linkedin ? "LinkedIn vinculado no site oficial." : "",
    data.social.tiktok ? "TikTok vinculado no site oficial." : "",
    data.social.youtube ? "YouTube vinculado no site oficial." : "",
    data.cnpj ? "CNPJ identificado no site público." : "",
    registry ? "Cadastro empresarial consultado na BrasilAPI; dados de sócios não são coletados." : ""
  ].filter(Boolean).join("\n");
  return {
    name, website: source.origin, sourceUrl: page.url, phone: data.phone || registry?.registryPhone || "",
    email: data.email || registry?.registryEmail || "",
    instagram: data.social.instagram, facebook: data.social.facebook, linkedin: data.social.linkedin,
    tiktok: data.social.tiktok, youtube: data.social.youtube,
    address: data.address || registry?.registryAddress || "", description: data.description, hasViewport: data.hasViewport,
    cnpj: data.cnpj || "", legalName: registry?.legalName || "", tradeName: registry?.tradeName || "",
    cnpjStatus: registry?.cnpjStatus || "", cnae: registry?.cnae || "", registrySource: registry?.registrySource || "",
    notes, collectedAt: new Date().toISOString(), source: registry ? "site público + BrasilAPI" : "site público"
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

const OVERPASS_ENDPOINTS = [
  "https://ovp.dresel.systems/api-sa/interpreter",
  "https://overpass-api.de/api/interpreter"
];

const BRAZIL_STATES = {
  AC: "Acre", AL: "Alagoas", AP: "Amapá", AM: "Amazonas", BA: "Bahia",
  CE: "Ceará", DF: "Distrito Federal", ES: "Espírito Santo", GO: "Goiás",
  MA: "Maranhão", MT: "Mato Grosso", MS: "Mato Grosso do Sul", MG: "Minas Gerais",
  PA: "Pará", PB: "Paraíba", PR: "Paraná", PE: "Pernambuco", PI: "Piauí",
  RJ: "Rio de Janeiro", RN: "Rio Grande do Norte", RS: "Rio Grande do Sul",
  RO: "Rondônia", RR: "Roraima", SC: "Santa Catarina", SP: "São Paulo",
  SE: "Sergipe", TO: "Tocantins"
};

function overpassEscape(value) {
  return String(value || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r|\n/g, " ");
}

function selectorsForSegment(query, opportunityType) {
  const text = String(query || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/clinica|odont|dentist|medic|saude|hospital|farmac|veterin/.test(text)) {
    return [
      'nwr["name"]["amenity"~"clinic|dentist|doctors|hospital|pharmacy|veterinary"](area.searchArea);',
      'nwr["name"]["healthcare"](area.searchArea);',
      'nwr["name"]["shop"="chemist"](area.searchArea);'
    ];
  }
  if (/restaurante|restaurant|lanchonete|cafe|cafeteria|bar\b|pizzaria|padaria|food/.test(text)) {
    return ['nwr["name"]["amenity"~"restaurant|cafe|fast_food|bar|pub|food_court|ice_cream"](area.searchArea);'];
  }
  if (/imobili|corretor|imovel|real estate/.test(text)) {
    return ['nwr["name"]["office"~"estate_agent|property_management"](area.searchArea);'];
  }
  if (/salao|beleza|barbearia|cabeleire|estetica|cosmet/.test(text)) {
    return ['nwr["name"]["shop"~"hairdresser|beauty|cosmetics|massage"](area.searchArea);'];
  }
  if (/hotel|pousada|hostel|hospedagem/.test(text)) {
    return ['nwr["name"]["tourism"~"hotel|guest_house|hostel|motel"](area.searchArea);'];
  }
  if (/oficina|automot|mecanica|autopeca|carro/.test(text)) {
    return [
      'nwr["name"]["shop"~"car|car_repair|tyres|motorcycle"](area.searchArea);',
      'nwr["name"]["craft"="car_repair"](area.searchArea);',
      'nwr["name"]["amenity"="car_repair"](area.searchArea);'
    ];
  }
  if (/loja|comercio|varejo|roupa|moda|mercado/.test(text)) {
    return ['nwr["name"]["shop"](area.searchArea);'];
  }
  if (/escritorio|consultoria|contabilidade|advocacia|agencia|servico profissional/.test(text)) {
    return ['nwr["name"]["office"](area.searchArea);'];
  }
  if (opportunityType === "no-site" || opportunityType === "social" || opportunityType === "no-instagram") {
    return [
      'nwr["name"]["shop"](area.searchArea);',
      'nwr["name"]["office"](area.searchArea);',
      'nwr["name"]["craft"](area.searchArea);',
      'nwr["name"]["amenity"~"restaurant|cafe|clinic|dentist|doctors|pharmacy|veterinary|car_repair|beauty_salon"](area.searchArea);'
    ];
  }
  return [
    'nwr["name"]["shop"](area.searchArea);',
    'nwr["name"]["office"](area.searchArea);',
    'nwr["name"]["craft"](area.searchArea);',
    'nwr["name"]["amenity"~"restaurant|cafe|bar|fast_food|clinic|dentist|doctors|pharmacy|veterinary|car_repair|school|bank|fuel"](area.searchArea);',
    'nwr["name"]["healthcare"](area.searchArea);',
    'nwr["name"]["tourism"~"hotel|guest_house|hostel"](area.searchArea);'
  ];
}

function buildOverpassQuery(city, state, query, opportunityType, limit) {
  const safeCity = overpassEscape(city);
  const stateName = BRAZIL_STATES[state] || "";
  let areaQuery = 'area["name"="' + safeCity + '"]["boundary"="administrative"]["admin_level"~"6|7|8"]->.searchArea;';
  let selectors = selectorsForSegment(query, opportunityType);
  if (stateName) {
    areaQuery = 'area["name"="' + overpassEscape(stateName) + '"]["boundary"="administrative"]["admin_level"="4"]->.stateArea;\n' +
      'area["name"="' + safeCity + '"]["boundary"="administrative"]["admin_level"~"6|7|8"]->.cityArea;';
    selectors = selectors.map((selector) => selector.replaceAll("(area.searchArea)", "(area.cityArea)(area.stateArea)"));
  }
  return '[out:json][timeout:20];\n' + areaQuery + '\n(\n' + selectors.join("\n") +
    '\n);\nout center ' + Math.min(80, Math.max(20, limit * 4)) + ';';
}

function normalizeWebsite(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const candidate = /^https?:\/\//i.test(raw) ? raw : "https://" + raw;
  try {
    const url = new URL(candidate);
    if (!["http:", "https:"].includes(url.protocol) || isSocialOrSearchHost(url.hostname)) return "";
    return url.origin + url.pathname.replace(/\/$/, "");
  } catch (_) { return ""; }
}

function normalizeSocial(value, network) {
  let raw = String(value || "").trim();
  if (!raw) return "";
  if (raw.startsWith("@")) raw = raw.slice(1);
  const bases = { instagram: "https://www.instagram.com/", facebook: "https://www.facebook.com/", linkedin: "https://www.linkedin.com/", tiktok: "https://www.tiktok.com/@", youtube: "https://www.youtube.com/" };
  const base = bases[network] || "https://www." + network + ".com/";
  if (!/^https?:\/\//i.test(raw)) raw = base + raw.replace(/^\/+/, "");
  try {
    const url = new URL(raw);
    if (!["http:", "https:"].includes(url.protocol)) return "";
    return url.href;
  } catch (_) { return ""; }
}

function mapOsmBusiness(element, city, state, query) {
  const tags = element.tags || {};
  const center = element.center || {};
  const lat = element.lat ?? center.lat;
  const lon = element.lon ?? center.lon;
  const osmUrl = "https://www.openstreetmap.org/" + element.type + "/" + element.id;
  const address = [
    [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(", "),
    tags["addr:suburb"], tags["addr:city"], tags["addr:state"], tags["addr:postcode"]
  ].filter(Boolean).join(" - ");
  const website = normalizeWebsite(tags["contact:website"] || tags.website);
  const phone = tags["contact:phone"] || tags.phone || tags["contact:mobile"] || "";
  const email = tags["contact:email"] || tags.email || "";
  const instagram = normalizeSocial(tags["contact:instagram"] || tags.instagram, "instagram");
  const facebook = normalizeSocial(tags["contact:facebook"] || tags.facebook, "facebook");
  const linkedin = normalizeSocial(tags["contact:linkedin"] || tags.linkedin, "linkedin");
  const tiktok = normalizeSocial(tags["contact:tiktok"] || tags.tiktok, "tiktok");
  const youtube = normalizeSocial(tags["contact:youtube"] || tags.youtube, "youtube");
  const cnpj = digitsOnly(tags["ref:vat"] || tags["tax_number"] || tags["company:registration"] || "");
  const category = tags.shop || tags.office || tags.amenity || tags.healthcare || tags.craft || tags.tourism || tags.leisure || "empresa";
  const coordinateLink = Number.isFinite(Number(lat)) && Number.isFinite(Number(lon))
    ? "https://www.openstreetmap.org/?mlat=" + encodeURIComponent(lat) + "&mlon=" + encodeURIComponent(lon) + "#map=18/" + lat + "/" + lon
    : "";
  const notes = [
    "Categoria no OpenStreetMap: " + category,
    address ? "Endereço cadastrado: " + address : "",
    website ? "Site listado no OpenStreetMap." : "Nenhum site listado no OpenStreetMap; isso não confirma que a empresa não tenha site.",
    instagram ? "Instagram cadastrado no OpenStreetMap." : "Instagram não listado no OpenStreetMap; verificar manualmente.",
    "Origem: OpenStreetMap contributors."
  ].filter(Boolean).join("\n");
  return {
    name: tags.name || tags.brand || tags.operator || "Empresa sem nome identificado",
    segment: query || category,
    category,
    website,
    sourceUrl: osmUrl,
    mapUrl: coordinateLink || osmUrl,
    phone: String(phone),
    email: String(email),
    instagram,
    facebook,
    linkedin,
    tiktok,
    youtube,
    cnpj: isValidNumericCnpj(cnpj) ? cnpj : "",
    address,
    city: tags["addr:city"] || city,
    state: tags["addr:state"] || state,
    websiteStatus: website ? "yes" : "unknown",
    notes,
    collectedAt: new Date().toISOString(),
    source: "OpenStreetMap"
  };
}

async function discoverBusinesses(city, state, query, opportunityType, limit) {
  if (!city) throw new Error("Informe uma cidade. A busca gratuita do OpenStreetMap é feita por município para evitar consultas nacionais excessivas.");
  const overpassQuery = buildOverpassQuery(city, state, query, opportunityType, limit);
  let payload = null;
  let lastError = null;
  for (let endpointIndex = 0; endpointIndex < OVERPASS_ENDPOINTS.length; endpointIndex++) {
    const endpoint = OVERPASS_ENDPOINTS[endpointIndex];
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          "User-Agent": USER_AGENT,
          "Accept": "application/json"
        },
        body: new URLSearchParams({ data: overpassQuery }),
        signal: AbortSignal.timeout(25000)
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const candidate = await response.json();
      if (!Array.isArray(candidate?.elements)) throw new Error("Resposta inesperada do servidor Overpass.");
      payload = candidate;
      break;
    } catch (error) {
      lastError = error;
    }
  }
  if (!payload) {
    const detail = lastError?.message || "servidores indisponíveis";
    throw new Error("Os servidores gratuitos do OpenStreetMap estão indisponíveis ou ocupados (" + detail + "). Aguarde e tente novamente.");
  }
  const records = [];
  const seen = new Set();
  for (const element of payload.elements) {
    const record = mapOsmBusiness(element, city, state, query);
    const key = record.name.toLowerCase() + "|" + (record.website || record.phone || record.sourceUrl);
    if (!record.name || seen.has(key)) continue;
    seen.add(key);
    records.push(record);
    if (records.length >= limit) break;
  }
  return records;
}



async function enrichOsmBusiness(record) {
  try {
    const crawled = record.website ? await fetchBusinessPage(record.website) : null;
    if (crawled?.skipped) {
      return { ...record, notes: record.notes + "\nSite não enriquecido: " + (crawled.reason || "não foi possível acessar o site.") };
    }
    const registry = crawled?.cnpj ? null : (record.cnpj ? await lookupCompanyRegistry(record.cnpj) : null);
    const enriched = crawled && !crawled.skipped ? crawled : {};
    return {
      ...record,
      name: record.name || enriched.name,
      phone: record.phone || enriched.phone || registry?.registryPhone || "",
      email: record.email || enriched.email || registry?.registryEmail || "",
      instagram: record.instagram || enriched.instagram || "",
      facebook: record.facebook || enriched.facebook || "",
      linkedin: record.linkedin || enriched.linkedin || "",
      tiktok: record.tiktok || enriched.tiktok || "",
      youtube: record.youtube || enriched.youtube || "",
      address: record.address || enriched.address || registry?.registryAddress || "",
      description: enriched.description || "",
      website: enriched.website || record.website,
      websiteStatus: record.website || enriched.website ? "yes" : "unknown",
      cnpj: enriched.cnpj || record.cnpj || "",
      legalName: enriched.legalName || registry?.legalName || "",
      tradeName: enriched.tradeName || registry?.tradeName || "",
      cnpjStatus: enriched.cnpjStatus || registry?.cnpjStatus || "",
      cnae: enriched.cnae || registry?.cnae || "",
      registrySource: enriched.registrySource || registry?.registrySource || "",
      notes: record.notes + (enriched.notes ? "\n\nDados adicionais extraídos do site público:\n" + enriched.notes : "") +
        (registry ? "\nCadastro empresarial consultado na BrasilAPI; dados de sócios não são coletados." : ""),
      source: [record.source, enriched.source, registry ? "BrasilAPI" : ""].filter(Boolean).join(" + "),
      collectedAt: new Date().toISOString()
    };
  } catch (error) {
    return { ...record, notes: record.notes + "\nSite não enriquecido: " + (error?.message || "erro de coleta.") };
  }
}


function normalizeResearchUrl(value, platform = "website") {
  const raw = String(value || "").trim().slice(0, 600);
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return "";
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (platform === "website") {
      if (isSocialOrSearchHost(host)) return "";
      return url.href;
    }
    const platforms = {
      instagram: ["instagram.com"],
      facebook: ["facebook.com", "fb.com"],
      linkedin: ["linkedin.com"],
      tiktok: ["tiktok.com"],
      youtube: ["youtube.com", "youtu.be"]
    };
    const allowed = platforms[platform] || [];
    if (!allowed.some((domain) => host === domain || host.endsWith("." + domain))) return "";
    const path = url.pathname.replace(/\/+$/, "");
    if (!path || path === "/") return "";
    if (platform === "instagram" && /^\/(p|reel|stories|explore|accounts)\b/i.test(path)) return "";
    if (platform === "tiktok" && !/^\/@[^/]+/i.test(path)) return "";
    return url.origin + path + url.search;
  } catch (_) {
    return "";
  }
}

function responseOutputText(response) {
  const chunks = [];
  for (const item of response?.output || []) {
    if (item.type !== "message") continue;
    for (const content of item.content || []) {
      if (content.type === "output_text" && typeof content.text === "string") chunks.push(content.text);
    }
  }
  return chunks.join("\n").trim();
}

function responseSearchSources(response) {
  const sources = [];
  const seen = new Set();
  for (const item of response?.output || []) {
    if (item.type !== "web_search_call") continue;
    for (const source of item.action?.sources || []) {
      const url = normalizeResearchUrl(source.url, "website") || normalizeResearchUrl(source.url, "facebook") ||
        normalizeResearchUrl(source.url, "instagram") || normalizeResearchUrl(source.url, "linkedin") ||
        normalizeResearchUrl(source.url, "tiktok") || normalizeResearchUrl(source.url, "youtube");
      if (!url || seen.has(url)) continue;
      seen.add(url);
      sources.push({
        title: String(source.title || source.url || "Fonte consultada").slice(0, 180),
        url,
        evidence: "Fonte recuperada pela ferramenta de busca da OpenAI."
      });
    }
  }
  return sources.slice(0, 40);
}

function openAiResearchSchema() {
  const status = { type: "string", enum: ["found", "not_found", "uncertain"] };
  const sourceSchema = {
    type: "object",
    additionalProperties: false,
    properties: {
      title: { type: "string" },
      url: { type: "string" },
      evidence: { type: "string" }
    },
    required: ["title", "url", "evidence"]
  };
  const businessSchema = {
    type: "object",
    additionalProperties: false,
    properties: {
      business_id: { type: "string" },
      match_confidence: { type: "string", enum: ["high", "medium", "low"] },
      summary: { type: "string" },
      website_status: status,
      website_url: { type: "string" },
      instagram_status: status,
      instagram_url: { type: "string" },
      facebook_status: status,
      facebook_url: { type: "string" },
      linkedin_status: status,
      linkedin_url: { type: "string" },
      tiktok_status: status,
      tiktok_url: { type: "string" },
      youtube_status: status,
      youtube_url: { type: "string" },
      sources: { type: "array", items: sourceSchema }
    },
    required: [
      "business_id", "match_confidence", "summary",
      "website_status", "website_url",
      "instagram_status", "instagram_url",
      "facebook_status", "facebook_url",
      "linkedin_status", "linkedin_url",
      "tiktok_status", "tiktok_url",
      "youtube_status", "youtube_url", "sources"
    ]
  };
  return {
    type: "json_schema",
    name: "prospector_web_research",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      properties: { businesses: { type: "array", items: businessSchema } },
      required: ["businesses"]
    }
  };
}

function validateResearchEntry(entry, record) {
  const urls = {
    website: normalizeResearchUrl(entry.website_url, "website"),
    instagram: normalizeResearchUrl(entry.instagram_url, "instagram"),
    facebook: normalizeResearchUrl(entry.facebook_url, "facebook"),
    linkedin: normalizeResearchUrl(entry.linkedin_url, "linkedin"),
    tiktok: normalizeResearchUrl(entry.tiktok_url, "tiktok"),
    youtube: normalizeResearchUrl(entry.youtube_url, "youtube")
  };
  const seen = new Set();
  const sources = [];
  for (const source of Array.isArray(entry.sources) ? entry.sources : []) {
    const url = normalizeResearchUrl(source.url, "website") || normalizeResearchUrl(source.url, "facebook") ||
      normalizeResearchUrl(source.url, "instagram") || normalizeResearchUrl(source.url, "linkedin") ||
      normalizeResearchUrl(source.url, "tiktok") || normalizeResearchUrl(source.url, "youtube");
    if (!url || seen.has(url)) continue;
    seen.add(url);
    sources.push({
      title: String(source.title || "Fonte consultada").slice(0, 180),
      url,
      evidence: String(source.evidence || "").slice(0, 300)
    });
  }
  const matchConfidence = ["high", "medium", "low"].includes(entry.match_confidence) ? entry.match_confidence : "low";
  const hasEvidence = sources.length > 0 && matchConfidence !== "low";
  const statuses = {};
  const verifiedUrls = {};
  for (const key of Object.keys(urls)) {
    const rawStatus = entry[key + "_status"];
    statuses[key] = urls[key] && hasEvidence ? "found" : rawStatus === "not_found" ? "not_found" : "uncertain";
    verifiedUrls[key] = statuses[key] === "found" ? urls[key] : "";
  }
  return {
    website: verifiedUrls.website,
    instagram: verifiedUrls.instagram,
    facebook: verifiedUrls.facebook,
    linkedin: verifiedUrls.linkedin,
    tiktok: verifiedUrls.tiktok,
    youtube: verifiedUrls.youtube,
    statuses,
    sources: sources.slice(0, 8),
    matchConfidence,
    summary: String(entry.summary || "").slice(0, 600)
  };
}

async function researchBusinessesWithOpenAI(records, city, state) {
  const apiKey = readSecret("OPENAI_API_KEY");
  if (!apiKey) {
    return {
      status: "not_configured",
      researchedCount: 0,
      eligibleCount: records.length,
      searchCalls: 0,
      model: "",
      message: "Integração preparada. Adicione OPENAI_API_KEY nas variáveis do Netlify com escopo Functions e publique novamente."
    };
  }
  if (!records.length) {
    return { status: "no_results", researchedCount: 0, eligibleCount: 0, searchCalls: 0, model: "" };
  }

  const model = readSecret("OPENAI_MODEL") || "gpt-6.2-astra";
  const candidates = records.map((record, index) => ({
    business_id: String(index),
    name: String(record.name || "").slice(0, 140),
    category: String(record.category || record.segment || "").slice(0, 100),
    city: String(record.city || city || "").slice(0, 100),
    state: String(record.state || state || "").slice(0, 60),
    address: String(record.address || "").slice(0, 180),
    existing_website: String(record.website || ""),
    existing_instagram: String(record.instagram || ""),
    existing_facebook: String(record.facebook || "")
  })).filter((record) => !record.existing_website || !record.existing_instagram || !record.existing_facebook)
    .slice(0, MAX_RESULTS);
  if (!candidates.length) {
    return {
      status: "nothing_missing",
      researchedCount: 0,
      eligibleCount: 0,
      searchCalls: 0,
      model,
      message: "Os resultados já possuem site, Instagram e Facebook cadastrados; nenhuma busca adicional foi necessária.",
      results: records
    };
  }
  const input = [
    "Você é um pesquisador de presença digital de empresas brasileiras para um CRM comercial.",
    "Pesquise cada empresa da lista usando a busca web ao vivo. Faça no máximo UMA chamada de busca por empresa, sempre procurando pelo nome exato junto com cidade e estado. Não use memória interna como prova.",
    "Identifique somente o site oficial e perfis sociais que correspondam à mesma empresa e localidade. Prefira o site oficial; use links sociais do próprio site ou perfis com nome, cidade, endereço ou categoria compatíveis.",
    "Não confunda homônimos. Se não puder vincular o resultado com segurança, marque uncertain e deixe a URL vazia.",
    "Use found somente quando tiver uma URL direta e evidência razoável. Use not_found somente quando a busca foi executada e não encontrou correspondência confiável. Isso significa não localizado na busca, não que a empresa definitivamente não possua o canal.",
    "Nunca invente domínios, usernames, URLs ou CNPJs. Não retorne páginas de busca como se fossem sites oficiais. Para cada achado, inclua fontes consultadas com URL e explique em poucas palavras o que sustentam.",
    "Não tente determinar se o Instagram está ativo, a frequência de publicações ou o conteúdo do link na bio; esta pesquisa não valida isso.",
    "Devolva exatamente um objeto por business_id da lista, preservando o ID. Use strings vazias quando uma URL não for confirmada.",
    "Empresas para pesquisar:",
    JSON.stringify(candidates)
  ].join("\n\n");

  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + apiKey,
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
      body: JSON.stringify({
        model,
        store: false,
        max_output_tokens: 5000,
        max_tool_calls: candidates.length,
        reasoning: { effort: "low" },
        tools: [{
          type: "web_search",
          search_context_size: "medium",
          user_location: {
            type: "approximate",
            city: city || null,
            region: state || null,
            country: "BR",
            timezone: "America/Sao_Paulo"
          }
        }],
        tool_choice: "required",
        include: ["web_search_call.action.sources"],
        text: { format: openAiResearchSchema() },
        input
      }),
      signal: AbortSignal.timeout(22000)
    });

    if (!response.ok) {
      const status = response.status;
      const message = status === 401
        ? "A chave OpenAI foi recusada. Confira OPENAI_API_KEY no Netlify."
        : status === 429
          ? "A OpenAI limitou a solicitação ou não há crédito disponível. Confira o uso e o faturamento da API."
          : "A pesquisa OpenAI falhou (HTTP " + status + "). Os resultados do OpenStreetMap foram mantidos.";
      return { status: status === 429 ? "rate_limited" : "error", researchedCount: 0, eligibleCount: candidates.length, searchCalls: 0, model, message };
    }

    const payload = await response.json();
    const outputText = responseOutputText(payload);
    let parsed;
    try { parsed = JSON.parse(outputText); }
    catch (_) {
      return { status: "invalid_response", researchedCount: 0, eligibleCount: candidates.length, searchCalls: 0, model, message: "A OpenAI respondeu, mas o resultado não pôde ser interpretado. A busca original foi preservada." };
    }
    const entries = Array.isArray(parsed?.businesses) ? parsed.businesses : [];
    const byId = new Map(entries.map((entry) => [String(entry.business_id), entry]));
    const searchCalls = (payload.output || []).filter((item) => item.type === "web_search_call").length;
    const enriched = records.map((record, index) => {
      const entry = byId.get(String(index));
      if (!entry) return record;
      const validated = validateResearchEntry(entry, { __searchResponse: payload });
      const website = record.website || validated.website;
      const instagram = record.instagram || validated.instagram;
      const facebook = record.facebook || validated.facebook;
      const linkedin = record.linkedin || validated.linkedin;
      const tiktok = record.tiktok || validated.tiktok;
      const youtube = record.youtube || validated.youtube;
      const sourceNotes = validated.sources.slice(0, 5).map((source) => source.title + ": " + source.url);
      const notes = [
        record.notes || "",
        "Pesquisa de presença digital com OpenAI Web Search.",
        validated.summary ? "Resumo da análise: " + validated.summary : "",
        website && !record.website ? "Site identificado pela pesquisa web: " + website : "",
        instagram && !record.instagram ? "Instagram identificado pela pesquisa web: " + instagram : "",
        facebook && !record.facebook ? "Facebook identificado pela pesquisa web: " + facebook : "",
        sourceNotes.length ? "Fontes da pesquisa web:\n" + sourceNotes.join("\n") : ""
      ].filter(Boolean).join("\n");
      return {
        ...record,
        website,
        instagram,
        facebook,
        linkedin,
        tiktok,
        youtube,
        websiteStatus: website ? "yes" : (record.websiteStatus || "unknown"),
        source: [record.source, "OpenAI Web Search"].filter(Boolean).join(" + "),
        notes,
        webResearch: {
          status: "completed",
          matchConfidence: validated.matchConfidence,
          summary: validated.summary,
          websiteStatus: record.website ? "found" : validated.statuses.website,
          instagramStatus: record.instagram ? "found" : validated.statuses.instagram,
          facebookStatus: record.facebook ? "found" : validated.statuses.facebook,
          linkedinStatus: record.linkedin ? "found" : validated.statuses.linkedin,
          tiktokStatus: record.tiktok ? "found" : validated.statuses.tiktok,
          youtubeStatus: record.youtube ? "found" : validated.statuses.youtube,
          bioLinkStatus: "not_checked",
          socialActivityStatus: "not_checked",
          sources: validated.sources,
          searchedAt: new Date().toISOString()
        },
        collectedAt: new Date().toISOString()
      };
    });

    return {
      status: "completed",
      researchedCount: enriched.filter((item) => item.webResearch?.status === "completed").length,
      eligibleCount: candidates.length,
      searchCalls,
      estimatedSearchToolCostUsd: Number((searchCalls * 0.01).toFixed(4)),
      model,
      message: "A busca web foi executada. Perfis e sites encontrados incluem fontes; itens não localizados ainda precisam de revisão.",
      results: enriched
    };
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return {
      status: timedOut ? "timeout" : "error",
      researchedCount: 0,
      eligibleCount: records.length,
      searchCalls: 0,
      model,
      message: timedOut
        ? "A pesquisa OpenAI excedeu o tempo limite. Os resultados originais foram preservados."
        : "Não foi possível completar a pesquisa OpenAI. Os resultados originais foram preservados."
    };
  }
}

function classifyBusiness(record) {
  const websiteFound = Boolean(record.website);
  const instagramFound = Boolean(record.instagram);
  const facebookFound = Boolean(record.facebook);
  const linkedinFound = Boolean(record.linkedin);
  const tiktokFound = Boolean(record.tiktok);
  const youtubeFound = Boolean(record.youtube);
  const sourceLabel = String(record.source || "").toLowerCase();
  const osmWasConsulted = sourceLabel.includes("openstreetmap");
  const siteWasScanned = sourceLabel.includes("site público") || sourceLabel.includes("site publico");
  const webWasSearched = record.webResearch?.status === "completed";
  const missingDigitalStatus = webWasSearched
    ? "not_found_in_web_search"
    : siteWasScanned
      ? "not_found_on_site"
      : osmWasConsulted ? "not_listed_in_osm" : "not_checked";
  const opportunities = [];

  if (!websiteFound) opportunities.push({
    service: "site",
    title: "Avaliar criação de site",
    reason: webWasSearched && record.webResearch.websiteStatus === "not_found"
      ? "A busca web não identificou um site oficial confiável. Confirme manualmente antes de abordar."
      : osmWasConsulted
        ? "Nenhum site consta no OpenStreetMap; pesquise o nome da empresa e confirme antes da abordagem."
        : "Nenhum site foi identificado nas fontes consultadas; confirme manualmente antes da abordagem.",
    confidence: "needs_review"
  });
  if (!instagramFound) opportunities.push({
    service: "social",
    title: "Avaliar Instagram e presença social",
    reason: webWasSearched && record.webResearch.instagramStatus === "not_found"
      ? "A busca web não identificou um Instagram confiável para esta empresa. Confirme manualmente se há perfil."
      : osmWasConsulted && !siteWasScanned
        ? "O Instagram não consta no OpenStreetMap; pesquise o nome da empresa antes de concluir que não possui perfil."
        : "Nenhum Instagram foi identificado nas fontes consultadas; confirme manualmente se há perfil e se está ativo.",
    confidence: "needs_review"
  });
  if (instagramFound) opportunities.push({
    service: "lynk3",
    title: "Revisar link da bio",
    reason: "Instagram identificado, mas o conteúdo do link na bio não foi verificado.",
    confidence: "needs_review"
  });

  const statusFor = (key, found) => {
    if (found) return "found";
    if (webWasSearched) return record.webResearch[key + "Status"] === "not_found" ? missingDigitalStatus : "not_identified";
    return missingDigitalStatus;
  };
  return {
    ...record,
    digitalPresence: {
      website: statusFor("website", websiteFound),
      instagram: statusFor("instagram", instagramFound),
      facebook: statusFor("facebook", facebookFound),
      linkedin: statusFor("linkedin", linkedinFound),
      tiktok: statusFor("tiktok", tiktokFound),
      youtube: statusFor("youtube", youtubeFound),
      bioLink: "not_checked",
      socialActivity: "not_checked",
      frequentPosting: "not_checked"
    },
    opportunities
  };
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
      ok: true,
      configured: true,
      provider: "OpenStreetMap Overpass + crawler próprio + OpenAI Web Search opcional",
      paidApiRequired: false,
      directUrlCrawling: true,
      openAiWebSearchConfigured: Boolean(readSecret("OPENAI_API_KEY")),
      openAiModel: readSecret("OPENAI_MODEL") || "gpt-6.2-astra",
      openAiMaxSearchCalls: MAX_RESULTS
    });
  }
  if (request.method !== "POST") return jsonResponse({ error: "Método não permitido." }, 405);

  let body;
  try { body = await request.json(); }
  catch (_) { return jsonResponse({ error: "Envie um corpo JSON válido." }, 400); }

  const query = String(body?.query || "").trim().slice(0, 140);
  const city = String(body?.city || "").trim().slice(0, 100);
  const state = String(body?.state || "").trim().slice(0, 30).toUpperCase();
  const opportunityType = String(body?.opportunityType || "all").trim().slice(0, 30);
  const limit = Math.min(MAX_RESULTS, Math.max(1, Number.parseInt(body?.limit, 10) || 8));
  const directUrls = Array.isArray(body?.urls)
    ? body.urls.map((value) => String(value || "").trim()).filter(Boolean).slice(0, MAX_RESULTS)
    : [];
  const enableAiResearch = body?.enableAiResearch !== false;

  if (!directUrls.length && !city) {
    return jsonResponse({ error: "Informe uma cidade para pesquisar negócios no OpenStreetMap." }, 400);
  }

  try {
    let results = [];
    let provider = "OpenStreetMap Overpass";
    const skipped = [];

    if (directUrls.length) {
      provider = "URLs públicas informadas";
      const crawled = await mapLimited(directUrls, 3, fetchBusinessPage);
      for (let index = 0; index < crawled.length; index++) {
        const item = crawled[index];
        if (!item || item.skipped) {
          if (item?.reason) skipped.push({ url: directUrls[index], reason: item.reason });
          continue;
        }
        results.push({ ...item, source: "Site público", websiteStatus: "yes" });
      }
    } else {
      const discovered = await discoverBusinesses(city, state, query, opportunityType, limit);
      // Enrich a small subset with website crawling so the function stays
      // within the serverless execution window; OSM records are useful alone.
      const crawlCandidates = discovered.filter((item) => item.website).slice(0, 4);
      const enriched = await mapLimited(crawlCandidates, 2, enrichOsmBusiness);
      const enrichmentBySource = new Map(enriched.map((item) => [item.sourceUrl, item]));
      results = discovered.map((item) => enrichmentBySource.get(item.sourceUrl) || item);
      const cnpjCandidates = results.filter((item) => item.cnpj && !item.legalName && !item.website).slice(0, 2);
      const registryOnly = await mapLimited(cnpjCandidates, 2, async (item) => {
        const registry = await lookupCompanyRegistry(item.cnpj);
        return registry ? {
          ...item,
          legalName: registry.legalName,
          tradeName: registry.tradeName,
          cnpjStatus: registry.cnpjStatus,
          cnae: registry.cnae,
          address: item.address || registry.registryAddress || "",
          phone: item.phone || registry.registryPhone || "",
          email: item.email || registry.registryEmail || "",
          registryAddress: registry.registryAddress,
          registryPhone: registry.registryPhone,
          registryEmail: registry.registryEmail,
          registrySource: registry.registrySource
        } : item;
      });
      const registryByCnpj = new Map(registryOnly.map((item) => [item.cnpj, item]));
      results = results.map((item) => registryByCnpj.get(item.cnpj) || item);
    }

    let aiResearch;
    if (!enableAiResearch) {
      aiResearch = { status: "skipped_by_user", researchedCount: 0, eligibleCount: results.length, searchCalls: 0, model: "", message: "Pesquisa com IA desativada nesta pesquisa." };
    } else if (!readSecret("OPENAI_API_KEY")) {
      aiResearch = { status: "not_configured", researchedCount: 0, eligibleCount: results.length, searchCalls: 0, model: "", message: "Integração preparada. Adicione OPENAI_API_KEY nas variáveis do Netlify com escopo Functions e publique novamente." };
    } else {
      const researched = await researchBusinessesWithOpenAI(results, city, state);
      aiResearch = {
        status: researched.status,
        researchedCount: researched.researchedCount,
        eligibleCount: researched.eligibleCount,
        searchCalls: researched.searchCalls,
        estimatedSearchToolCostUsd: researched.estimatedSearchToolCostUsd || 0,
        model: researched.model || "",
        message: researched.message || ""
      };
      if (Array.isArray(researched.results)) results = researched.results;
    }

    results = results.map(classifyBusiness);

    return jsonResponse({
      ok: true,
      provider: aiResearch.status === "completed" ? provider + " + OpenAI Web Search" : provider,
      query: query || null,
      location: [city, state].filter(Boolean).join(" / "),
      candidateCount: directUrls.length || results.length,
      pagesSkipped: skipped.length,
      totalFound: results.length,
      results,
      aiResearch,
      skipped: skipped.slice(0, 8),
      attribution: "© OpenStreetMap contributors — ODbL",
      notice: "Dados de estabelecimentos cadastrados no OpenStreetMap e, quando permitido, enriquecidos com informações dos sites públicos. Revise antes de cadastrar."
    });
  } catch (error) {
    return jsonResponse({ error: error?.message || "Erro inesperado na prospecção." }, 502);
  }
};

export const config = {
  rateLimit: { action: "rate_limit", aggregateBy: "ip", windowSize: 60, windowLimit: 4 }
};
