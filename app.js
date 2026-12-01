"use strict";

(function () {
  const KEY = "prospector.leads.v1";
  const SETTINGS_KEY = "prospector.settings.v1";
  const DEFAULT_SETTINGS = {
    lynk3: "https://lynk3.netlify.app/demo",
    site: "",
    social: "",
    templates: ""
  };

  const SERVICES = {
    lynk3: { name: "Lynk3 — página de links", price: "R$ 50", recurring: "R$ 10/mês", description: "Implantação de página personalizada com manutenção mensal.", features: ["Página personalizada", "WhatsApp e redes sociais", "Catálogo e localização"] },
    site: { name: "Site básico", price: "R$ 500", recurring: "R$ 100/mês", description: "Site institucional básico com manutenção mensal.", features: ["Apresentação da empresa", "Serviços e informações", "Contato e WhatsApp"] },
    social: { name: "Design + Social Media", price: "R$ 500/mês", recurring: "Plano mensal", description: "Criação de conteúdo visual e apoio à presença digital da empresa.", features: ["Artes para redes sociais", "Conteúdo planejado", "Identidade das publicações"] },
    "templates-ready": { name: "Pacote de artes prontas", price: "R$ 50", recurring: "Acesso vitalício", description: "Acesso vitalício a modelos prontos e editáveis.", features: ["Modelos editáveis", "Acesso vitalício", "Uso prático no dia a dia"] },
    "templates-custom": { name: "Pacote de artes personalizado", price: "R$ 100", recurring: "Pagamento único", description: "Criação de um pacote de artes personalizado para a empresa.", features: ["Artes personalizadas", "Identidade da empresa", "Arquivos editáveis"] }
  };

  const STATUS = {
    new: "Novo",
    contacted: "Contatado",
    interested: "Interessado",
    proposal: "Proposta enviada",
    won: "Cliente ganho",
    lost: "Perdido"
  };

  const TEMPLATES = {
    site: "Olá! Tudo bem?\n\nEstava pesquisando empresas da região e encontrei a {empresa}.\n\nPercebi que vocês ainda não possuem um site próprio. Trabalho com criação de sites profissionais para empresas, ajudando a apresentar os serviços, facilitar o contato pelo WhatsApp e fortalecer a presença digital.\n\n{demoLine}O investimento é de R$ 500 pela implantação e R$ 100 mensais pela manutenção.\n\nPosso apresentar uma proposta sem compromisso?",
    lynk3: "Olá! Tudo bem?\n\nConheci o perfil da {empresa} e percebi que seria interessante ter um link personalizado na bio, reunindo WhatsApp, localização, produtos, serviços e outras redes sociais em uma única página.\n\nTrabalho com criação de páginas personalizadas, que funcionam como um cartão de visitas digital.\n\n{demoLine}A implantação custa R$ 50 e a manutenção é de apenas R$ 10 por mês.\n\nGostaria de conhecer uma demonstração personalizada?",
    social: "Olá! Tudo bem?\n\nEncontrei a {empresa} durante uma pesquisa de empresas{cityLine}.\n\nTrabalho com design gráfico e gestão de redes sociais, ajudando empresas a construir uma presença digital mais profissional, com artes, publicações e conteúdos planejados.\n\nGostaria de apresentar uma proposta para ajudar a empresa de vocês a começar ou fortalecer sua presença nas redes sociais.\n\n{demoLine}O plano mensal é de R$ 500.\n\nVocês têm interesse em conhecer melhor o serviço?",
    "templates-ready": "Olá! Tudo bem?\n\nGostaria de apresentar uma solução para facilitar a criação de conteúdos da {empresa}.\n\nTrabalho com pacotes de artes profissionais e editáveis para divulgar produtos, serviços, promoções e novidades com praticidade.\n\nA opção de modelos prontos custa R$ 50, com acesso vitalício.\n\n{demoLine}Posso enviar alguns exemplos para vocês conhecerem?",
    "templates-custom": "Olá! Tudo bem?\n\nGostaria de apresentar uma solução para a comunicação visual da {empresa}.\n\nCrio pacotes de artes personalizados para a identidade de cada negócio, ajudando a manter uma comunicação mais profissional nas redes sociais.\n\nO pacote personalizado custa R$ 100.\n\n{demoLine}Posso enviar alguns exemplos e explicar como funciona?"
  };

  let leads = loadJson(KEY, []);
  let settings = Object.assign({}, DEFAULT_SETTINGS, loadJson(SETTINGS_KEY, {}));
  let toastTimer;
  let crawlResults = [];

  function loadJson(key, fallback) {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return value === null ? fallback : value;
    } catch (error) {
      return fallback;
    }
  }

  function saveLeads() {
    localStorage.setItem(KEY, JSON.stringify(leads));
    renderAll();
  }

  function saveSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }

  function byId(id) { return document.getElementById(id); }
  function escapeHtml(value) {
    return String(value || "").replace(/[&<>"']/g, function (char) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char];
    });
  }

  function toast(message) {
    const el = byId("toast");
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 2600);
  }

  function id() {
    return "lead-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  }

  function labelForStatus(status) { return STATUS[status] || STATUS.new; }
  function statusClass(status) { return "status-" + (STATUS[status] ? status : "new"); }
  function dateLabel(value) {
    if (!value) return "—";
    const date = new Date(value + "T12:00:00");
    return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  }

  function recommendedProducts(lead) {
    const result = [];
    if (lead.websiteStatus === "no") result.push("site");
    if (lead.instagramActive === "no") result.push("social");
    if (lead.instagram && lead.bioLink === "no") result.push("lynk3");
    if (lead.publishesFrequently === "yes") result.push("templates-ready");
    if (lead.notes && /personaliz|identidade visual|artes exclusivas/i.test(lead.notes)) result.push("templates-custom");
    return Array.from(new Set(result));
  }

  function productNames(keys) { return keys.map(function (key) { return SERVICES[key] ? SERVICES[key].name : key; }); }

  function go(view) {
    document.querySelectorAll(".view").forEach(function (section) { section.classList.toggle("active", section.id === "view-" + view); });
    document.querySelectorAll(".nav-item[data-view]").forEach(function (button) { button.classList.toggle("active", button.dataset.view === view); });
    const titles = { dashboard: "Visão geral", leads: "Meus leads", prospecting: "Prospecção", messages: "Mensagens", services: "Serviços e preços", settings: "Configurações" };
    byId("breadcrumbCurrent").textContent = titles[view] || "Workspace";
    byId("sidebar").classList.remove("open");
    if (view === "messages") refreshMessageLeadOptions();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openModal(lead) {
    byId("leadForm").reset();
    byId("leadId").value = lead ? lead.id : "";
    byId("modalTitle").textContent = lead ? "Editar lead" : "Novo lead";
    byId("leadName").value = lead ? lead.name || "" : "";
    byId("leadSegment").value = lead ? lead.segment || "" : "";
    byId("leadCity").value = lead ? lead.city || "" : "";
    byId("leadState").value = lead ? lead.state || "MG" : "MG";
    byId("leadPhone").value = lead ? lead.phone || "" : "";
    byId("leadEmail").value = lead ? lead.email || "" : "";
    byId("leadInstagram").value = lead ? lead.instagram || "" : "";
    byId("leadWebsite").value = lead ? lead.website || "" : "";
    byId("leadSourceUrl").value = lead ? lead.sourceUrl || "" : "";
    byId("leadWebsiteStatus").value = lead ? lead.websiteStatus || "unknown" : "unknown";
    byId("leadInstagramActive").value = lead ? lead.instagramActive || "unknown" : "unknown";
    byId("leadBioLink").value = lead ? lead.bioLink || "unknown" : "unknown";
    byId("leadPublishesFrequently").value = lead ? lead.publishesFrequently || "unknown" : "unknown";
    byId("leadStatus").value = lead ? lead.status || "new" : "new";
    byId("leadFollowUp").value = lead ? lead.followUp || "" : "";
    byId("leadNotes").value = lead ? lead.notes || "" : "";
    updateRecommendations();
    byId("leadModal").hidden = false;
    byId("leadName").focus();
  }

  function closeModal() { byId("leadModal").hidden = true; }

  function updateRecommendations() {
    const draft = {
      website: byId("leadWebsite").value.trim(),
      sourceUrl: byId("leadSourceUrl").value.trim(),
      websiteStatus: byId("leadWebsiteStatus").value,
      instagram: byId("leadInstagram").value.trim(),
      instagramActive: byId("leadInstagramActive").value,
      bioLink: byId("leadBioLink").value,
      notes: byId("leadNotes").value
    };
    const products = recommendedProducts(draft);
    byId("leadRecommendations").innerHTML = "<strong>Ofertas sugeridas</strong><p>" +
      (products.length ? productNames(products).map(escapeHtml).join(" · ") : "Preencha os dados para receber sugestões comerciais.") + "</p>";
  }

  function saveLead(event) {
    event.preventDefault();
    const leadId = byId("leadId").value;
    const existing = leads.find(function (lead) { return lead.id === leadId; });
    const lead = {
      id: leadId || id(),
      name: byId("leadName").value.trim(),
      segment: byId("leadSegment").value.trim(),
      city: byId("leadCity").value.trim(),
      state: byId("leadState").value.trim().toUpperCase(),
      phone: byId("leadPhone").value.trim(),
      email: byId("leadEmail").value.trim(),
      instagram: byId("leadInstagram").value.trim(),
      website: byId("leadWebsite").value.trim(),
      instagramActive: byId("leadInstagramActive").value,
      bioLink: byId("leadBioLink").value,
      publishesFrequently: byId("leadPublishesFrequently").value,
      status: byId("leadStatus").value,
      followUp: byId("leadFollowUp").value,
      notes: byId("leadNotes").value.trim(),
      createdAt: existing ? existing.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    if (existing) leads = leads.map(function (item) { return item.id === leadId ? lead : item; });
    else leads.unshift(lead);
    saveLeads();
    closeModal();
    toast(existing ? "Lead atualizado." : "Lead cadastrado.");
  }

  function renderDashboard() {
    const total = leads.length;
    const fresh = leads.filter(function (lead) { return lead.status === "new"; }).length;
    const negotiation = leads.filter(function (lead) { return ["contacted", "interested", "proposal"].includes(lead.status); }).length;
    const won = leads.filter(function (lead) { return lead.status === "won"; }).length;
    byId("statTotal").textContent = total;
    byId("statNew").textContent = fresh;
    byId("statNegotiation").textContent = negotiation;
    byId("statWon").textContent = won;
    byId("navLeadCount").textContent = total;

    const recent = leads.slice().sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); }).slice(0, 5);
    byId("recentLeads").innerHTML = recent.length ? recent.map(function (lead) {
      return '<div class="recent-row"><div class="company-avatar">' + escapeHtml((lead.name || "?").slice(0, 1).toUpperCase()) + '</div><div class="recent-main"><strong>' + escapeHtml(lead.name) + '</strong><small>' + escapeHtml([lead.segment, lead.city].filter(Boolean).join(" · ") || "Sem segmento informado") + '</small></div><span class="status-pill ' + statusClass(lead.status) + '">' + labelForStatus(lead.status) + '</span></div>';
    }).join("") : '<div class="empty-state compact"><span>◉</span><strong>Nenhum lead cadastrado</strong><p>Adicione uma empresa ou comece uma pesquisa.</p></div>';

    const due = leads.filter(function (lead) { return lead.followUp && lead.status !== "won" && lead.status !== "lost"; }).sort(function (a, b) { return a.followUp.localeCompare(b.followUp); }).slice(0, 5);
    byId("followUpList").innerHTML = due.length ? due.map(function (lead) {
      const parts = lead.followUp.split("-");
      return '<div class="follow-row"><div class="follow-date"><strong>' + parts[2] + '</strong>' + parts[1] + '</div><div class="follow-main"><strong>' + escapeHtml(lead.name) + '</strong><small>' + escapeHtml(labelForStatus(lead.status)) + ' · ' + escapeHtml(lead.city || "Sem cidade") + '</small></div></div>';
    }).join("") : '<div class="empty-state compact"><span>◷</span><strong>Agenda livre</strong><p>Defina datas de retorno nos seus leads.</p></div>';

    byId("pipeline").innerHTML = Object.keys(STATUS).map(function (key) {
      const count = leads.filter(function (lead) { return lead.status === key; }).length;
      return '<div class="pipeline-stage"><span>' + STATUS[key] + '</span><strong>' + count + '</strong></div>';
    }).join("");
  }

  function renderLeadTable() {
    const search = byId("leadSearch").value.trim().toLowerCase();
    const status = byId("statusFilter").value;
    const product = byId("productFilter").value;
    const filtered = leads.filter(function (lead) {
      const text = [lead.name, lead.segment, lead.city, lead.state, lead.phone, lead.instagram, lead.notes].join(" ").toLowerCase();
      const matchesProducts = !product || recommendedProducts(lead).includes(product) || (product === "templates" && (recommendedProducts(lead).includes("templates-ready") || recommendedProducts(lead).includes("templates-custom")));
      return (!search || text.includes(search)) && (!status || lead.status === status) && matchesProducts;
    });
    byId("leadResultCount").textContent = filtered.length + (filtered.length === 1 ? " lead" : " leads");
    if (!filtered.length) {
      byId("leadTableBody").innerHTML = '<tr><td colspan="6"><div class="empty-state"><span>◉</span><strong>Nenhum resultado encontrado</strong><p>Experimente alterar os filtros ou cadastre um novo lead.</p></div></td></tr>';
      return;
    }
    byId("leadTableBody").innerHTML = filtered.map(function (lead) {
      const recs = recommendedProducts(lead);
      const productTags = recs.map(function (key) { return '<span class="tag">' + escapeHtml(SERVICES[key] ? SERVICES[key].name : key) + '</span>'; });
      const hintValues = Array.isArray(lead.opportunityHints) ? lead.opportunityHints : String(lead.opportunityHints || "").split("|").map(function (value) { return value.trim(); }).filter(Boolean);
      const hintTags = hintValues.map(function (value) { return '<span class="tag tag-review">Avaliar: ' + escapeHtml(value) + '</span>'; });
      const tags = productTags.concat(hintTags).join("") || '<span class="tag">Analisar oportunidade</span>';
      return '<tr><td><div class="table-company"><div class="company-avatar">' + escapeHtml((lead.name || "?").slice(0, 1).toUpperCase()) + '</div><div><strong>' + escapeHtml(lead.name) + '</strong><small>' + escapeHtml(lead.segment || lead.phone || lead.email || "Sem contato informado") + '</small></div></div></td><td>' + escapeHtml([lead.city, lead.state].filter(Boolean).join(" / ") || "—") + '</td><td><div class="opportunity-tags">' + tags + '</div></td><td><span class="status-pill ' + statusClass(lead.status) + '">' + labelForStatus(lead.status) + '</span></td><td>' + dateLabel(lead.followUp) + '</td><td><button class="row-action" data-edit="' + escapeHtml(lead.id) + '" aria-label="Editar lead">···</button></td></tr>';
    }).join("");
  }

  function renderServices() {
    byId("serviceCards").innerHTML = Object.keys(SERVICES).map(function (key) {
      const item = SERVICES[key];
      return '<article class="service-card"><div class="service-card-top"><span class="service-symbol">' + (key === "site" ? "▣" : key === "lynk3" ? "↗" : key === "social" ? "✎" : "▤") + '</span><span class="tag">' + (key.indexOf("templates") === 0 ? "Produto avulso" : "Serviço") + '</span></div><h2>' + escapeHtml(item.name) + '</h2><p class="service-description">' + escapeHtml(item.description) + '</p><div class="service-price">' + escapeHtml(item.price) + ' <small>· ' + escapeHtml(item.recurring) + '</small></div><div class="service-details">' + item.features.map(function (feature) { return '<span>' + escapeHtml(feature) + '</span>'; }).join("") + '</div></article>';
    }).join("");
  }

  function refreshMessageLeadOptions() {
    const select = byId("messageLead");
    const current = select.value;
    select.innerHTML = '<option value="">Personalizar manualmente</option>' + leads.map(function (lead) {
      return '<option value="' + escapeHtml(lead.id) + '">' + escapeHtml(lead.name + (lead.city ? " — " + lead.city : "")) + '</option>';
    }).join("");
    if (leads.some(function (lead) { return lead.id === current; })) select.value = current;
  }

  function fillMessageFromLead() {
    const lead = leads.find(function (item) { return item.id === byId("messageLead").value; });
    if (!lead) return;
    byId("messageCompany").value = lead.name || "";
    byId("messageCity").value = lead.city || "";
    const recs = recommendedProducts(lead);
    if (recs.length) byId("messageProduct").value = recs[0] === "templates-ready" || recs[0] === "templates-custom" ? recs[0] : recs[0];
    setDemoForProduct();
    generateMessage();
  }

  function setDemoForProduct() {
    const product = byId("messageProduct").value;
    const key = product === "templates-ready" || product === "templates-custom" ? "templates" : product;
    byId("messageDemo").value = settings[key] || "";
  }

  function generateMessage() {
    const product = byId("messageProduct").value;
    const template = TEMPLATES[product] || TEMPLATES.site;
    const company = byId("messageCompany").value.trim() || "[Nome da empresa]";
    const city = byId("messageCity").value.trim();
    const demo = byId("messageDemo").value.trim();
    const demoLine = demo ? "Preparei uma demonstração para vocês conhecerem:\n" + demo + "\n\n" : "Posso enviar uma demonstração para vocês conhecerem melhor.\n\n";
    const message = template
      .replace(/\{empresa\}/g, company)
      .replace(/\{cityLine\}/g, city ? " de " + city : "")
      .replace(/\{demoLine\}/g, demoLine);
    byId("messagePreview").value = message;
    updateMessageLength();
  }

  function updateMessageLength() {
    byId("messageLength").textContent = byId("messagePreview").value.length + " caracteres";
  }

  function renderTemplateCards() {
    const cards = [
      ["site", "Empresa sem site", "Apresente o site institucional e a manutenção mensal."],
      ["lynk3", "Instagram sem link na bio", "Ofereça uma página única para reunir os principais links."],
      ["social", "Instagram inativo ou ausente", "Aborde a empresa com uma proposta de presença digital."],
      ["templates-ready", "Pacote de artes prontas", "Venda modelos editáveis com acesso vitalício."],
      ["templates-custom", "Artes personalizadas", "Apresente um pacote sob medida para a marca."]
    ];
    byId("templateCards").innerHTML = cards.map(function (card) {
      return '<div class="template-card"><strong>' + card[1] + '</strong><p>' + card[2] + '</p><button data-template="' + card[0] + '">Usar abordagem →</button></div>';
    }).join("");
  }

  function renderSettings() {
    byId("demoLynk3").value = settings.lynk3 || "";
    byId("demoSite").value = settings.site || "";
    byId("demoSocial").value = settings.social || "";
    byId("demoTemplates").value = settings.templates || "";
  }

  function renderAll() {
    renderDashboard();
    renderLeadTable();
    renderServices();
    refreshMessageLeadOptions();
  }

  function setCrawlStatus(message, isError) {
    const status = byId("crawlStatus");
    status.hidden = !message;
    status.classList.toggle("is-error", Boolean(isError));
    status.textContent = message || "";
  }

  function renderCrawlResults(payload) {
    crawlResults = Array.isArray(payload.results) ? payload.results : [];
    const output = byId("crawlResults");
    output.hidden = false;
    if (!crawlResults.length) {
      output.innerHTML = '<div class="crawl-empty"><strong>Nenhuma empresa foi encontrada nesta pesquisa.</strong><p>' +
        escapeHtml(payload.message || "Tente outro termo ou informe URLs públicas para rastrear.") + '</p></div>';
      return;
    }
    const cards = crawlResults.map(function (item, index) {
      const saved = leads.some(function (lead) {
        const sameWebsite = lead.website && item.website && lead.website.replace(/\/$/, "") === item.website.replace(/\/$/, "");
        const sameSource = item.sourceUrl && lead.sourceUrl && lead.sourceUrl === item.sourceUrl;
        return sameWebsite || sameSource;
      });
      const contacts = [];
      if (item.phone) contacts.push('<span>☎ ' + escapeHtml(item.phone) + '</span>');
      if (item.email) contacts.push('<span>✉ ' + escapeHtml(item.email) + '</span>');
      if (!contacts.length) contacts.push('<span>Sem telefone/e-mail detectado</span>');
      const profileLinks = [
        ["Instagram", item.instagram], ["Facebook", item.facebook], ["LinkedIn", item.linkedin],
        ["TikTok", item.tiktok], ["YouTube", item.youtube]
      ].filter(function (entry) { return Boolean(entry[1]); }).map(function (entry) {
        return '<a class="crawl-profile-link" href="' + escapeHtml(entry[1]) + '" target="_blank" rel="noopener noreferrer">' + entry[0] + ' ↗</a>';
      }).join("");
      const presence = item.digitalPresence || {};
      const statusFor = function (key, detected) {
        if (presence[key]) return presence[key];
        return detected ? "found" : "not_identified";
      };
      const statusLabel = function (value) {
        if (value === "found") return '<span class="presence-state is-found">Encontrado</span>';
        if (value === "not_checked") return '<span class="presence-state is-unverified">Não verificado</span>';
        if (value === "not_listed_in_osm") return '<span class="presence-state is-source-limited">Não consta no OpenStreetMap</span>';
        if (value === "not_found_on_site") return '<span class="presence-state is-missing">Não encontrado no site analisado</span>';
        if (value === "not_found_in_web_search") return '<span class="presence-state is-missing">Não localizado na busca web</span>';
        if (value === "not_identified") return '<span class="presence-state is-unverified">Não identificado nas fontes</span>';
        return '<span class="presence-state is-unverified">Não verificado</span>';
      };
      const statusRows = [
        ["Site", statusFor("website", item.website)],
        ["Instagram", statusFor("instagram", item.instagram)],
        ["Facebook", statusFor("facebook", item.facebook)],
        ["Link na bio", presence.bioLink || "not_checked"],
        ["Atividade / frequência de posts", presence.socialActivity || "not_checked"]
      ].map(function (entry) {
        return '<div class="presence-row"><span>' + entry[0] + '</span>' + statusLabel(entry[1]) + '</div>';
      }).join("");
      const opportunities = Array.isArray(item.opportunities) ? item.opportunities : [];
      const opportunitiesHtml = opportunities.length
        ? opportunities.map(function (opportunity) {
            return '<div class="crawl-opportunity"><strong>' + escapeHtml(opportunity.title || "Oportunidade para avaliar") + '</strong><small>' +
              escapeHtml(opportunity.reason || "Revise este sinal antes de abordar a empresa.") + '</small></div>';
          }).join("")
        : '<p class="crawl-no-opportunity">Nenhuma oportunidade específica identificada automaticamente.</p>';
      const companyRegistry = item.legalName
        ? '<div class="crawl-registry"><strong>' + escapeHtml(item.tradeName || item.legalName) + '</strong><small>' +
          escapeHtml(item.legalName) + (item.cnpjStatus ? ' · Situação: ' + escapeHtml(item.cnpjStatus) : '') +
          (item.cnae ? '<br>Atividade: ' + escapeHtml(item.cnae) : '') +
          (item.cnpj ? '<br>CNPJ: ' + escapeHtml(item.cnpj) : '') + '</small></div>'
        : '';
      const cityForSearch = item.city || byId("searchCity").value.trim();
      const stateForSearch = item.state || byId("searchState").value;
      const identityQuery = '"' + (item.name || "") + '" ' + cityForSearch + ' ' + stateForSearch + ' Brasil';
      const quickSearches = [
        ["Pesquisar site", identityQuery],
        ["Pesquisar Instagram", 'site:instagram.com "' + (item.name || "") + '" "' + cityForSearch + '"'],
        ["Pesquisar Facebook", 'site:facebook.com "' + (item.name || "") + '" "' + cityForSearch + '"']
      ];
      const quickSearchHtml = quickSearches.map(function (search) {
        return '<a href="https://www.google.com/search?q=' + encodeURIComponent(search[1]) + '" target="_blank" rel="noopener noreferrer">' +
          escapeHtml(search[0]) + ' ↗</a>';
      }).join("");
      const webResearch = item.webResearch || {};
      const webSourcesHtml = (Array.isArray(webResearch.sources) ? webResearch.sources : []).map(function (source) {
        if (!source.url) return "";
        return '<li><a href="' + escapeHtml(source.url) + '" target="_blank" rel="noopener noreferrer">' +
          escapeHtml(source.title || source.url) + ' ↗</a>' +
          (source.evidence ? '<small>' + escapeHtml(source.evidence) + '</small>' : '') + '</li>';
      }).filter(Boolean).join("");
      const webResearchHtml = webResearch.status === "completed"
        ? '<section class="crawl-ai-research"><div class="crawl-section-title">Pesquisa web com IA</div>' +
          '<div class="crawl-ai-confidence">Correspondência: ' + escapeHtml(webResearch.matchConfidence || "não informada") + '</div>' +
          (webResearch.summary ? '<p>' + escapeHtml(webResearch.summary) + '</p>' : '') +
          (webSourcesHtml ? '<ul class="crawl-ai-sources">' + webSourcesHtml + '</ul>' : '<small>Não foram retornadas fontes individuais para este registro.</small>') +
          '<small>Link na bio e atividade do perfil não foram verificados.</small></section>'
        : '';
      const sourceValue = String(item.source || "");
      const hasOpenAiSource = sourceValue.indexOf("OpenAI Web Search") >= 0;
      const hasOsmSource = sourceValue.indexOf("OpenStreetMap") >= 0;
      const sourceLabel = hasOpenAiSource
        ? (hasOsmSource ? "OPENSTREETMAP + OPENAI" : "SITE + OPENAI")
        : (hasOsmSource ? "OPENSTREETMAP" : "SITE PÚBLICO");
      const primaryUrl = item.website || item.mapUrl || item.sourceUrl || "#";
      const primaryLabel = item.website || "Site não listado · abrir registro público";
      return '<article class="crawl-card"><div class="crawl-card-top"><span class="crawl-card-icon">⌕</span><span class="crawl-source-label">' + sourceLabel + '</span></div>' +
        '<h3>' + escapeHtml(item.name || "Empresa encontrada") + '</h3>' +
        '<a class="crawl-domain" href="' + escapeHtml(primaryUrl) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(primaryLabel) + ' ↗</a>' +
        (item.category ? '<p class="crawl-category">Categoria: ' + escapeHtml(item.category) + '</p>' : '') +
        '<div class="crawl-contact">' + contacts.join("") + '</div>' +
        (profileLinks ? '<div class="crawl-profile-links">' + profileLinks + '</div>' : '') +
        '<section class="crawl-classification"><div class="crawl-section-title">Presença digital identificada</div>' + statusRows + '</section>' +
        '<section class="crawl-opportunities"><div class="crawl-section-title">Oportunidades para avaliar</div>' + opportunitiesHtml + '</section>' +
        webResearchHtml +
        '<details class="crawl-web-search"><summary>Investigar manualmente na web</summary><div class="crawl-web-search-links">' + quickSearchHtml + '</div><small>Essas pesquisas abrem o Google em outra aba; os resultados precisam ser conferidos e não são importados automaticamente.</small></details>' +
        companyRegistry +
        (item.description ? '<p class="crawl-description">' + escapeHtml(item.description) + '</p>' : '') +
        (item.notes ? '<details class="crawl-details"><summary>Ver detalhes e fontes coletadas</summary><p>' + escapeHtml(item.notes) + '</p></details>' : '') +
        '<div class="crawl-card-actions"><a href="' + escapeHtml(item.sourceUrl || item.website || "#") + '" target="_blank" rel="noopener noreferrer" class="crawl-source-link">Ver registro de origem</a>' +
        '<button type="button" class="button ' + (saved ? 'button-secondary' : 'button-primary') + '" data-save-crawl="' + index + '" ' + (saved ? 'disabled' : '') + '>' +
        (saved ? 'Já está no CRM' : '＋ Salvar lead') + '</button></div></article>';
    });
    const aiResearch = payload.aiResearch || {};
    let aiBanner = "";
    if (aiResearch.status === "completed") {
      const estimatedCost = Number(aiResearch.estimatedSearchToolCostUsd || 0);
      aiBanner = '<div class="crawl-ai-banner is-ready"><strong>Pesquisa com OpenAI concluída</strong><p>' +
        Number(aiResearch.researchedCount || 0) + ' de ' + Number(aiResearch.eligibleCount || 0) +
        ' empresa(s) analisada(s) · ' + Number(aiResearch.searchCalls || 0) + ' chamada(s) de busca web.' +
        (estimatedCost ? ' Estimativa da busca: US$ ' + estimatedCost.toFixed(2) + ' + tokens do modelo.' : ' Custos de tokens seguem a tabela do modelo.') +
        '</p><small>As fontes ficam disponíveis dentro de cada cartão. Não há verificação automática do link na bio ou de atividade recente.</small></div>';
    } else if (aiResearch.status === "not_configured") {
      aiBanner = '<div class="crawl-ai-banner is-pending"><strong>Integração OpenAI preparada — aguardando chave</strong><p>Adicione OPENAI_API_KEY no Netlify com escopo Functions e publique um novo deploy para ativar a pesquisa na internet.</p></div>';
    } else if (aiResearch.status === "nothing_missing") {
      aiBanner = '<div class="crawl-ai-banner is-ready"><strong>Nenhuma busca adicional necessária</strong><p>Os resultados já tinham site, Instagram e Facebook identificados nas fontes coletadas.</p></div>';
    } else if (aiResearch.status === "skipped_by_user") {
      aiBanner = '<div class="crawl-ai-banner is-muted"><strong>Pesquisa com IA desativada</strong><p>Esta pesquisa usou apenas as fontes abertas já configuradas.</p></div>';
    } else if (aiResearch.status && aiResearch.status !== "no_results") {
      aiBanner = '<div class="crawl-ai-banner is-warning"><strong>Pesquisa OpenAI não concluída</strong><p>' +
        escapeHtml(aiResearch.message || "Os dados do OpenStreetMap foram preservados; a pesquisa com IA não foi concluída.") + '</p></div>';
    }
    output.innerHTML = '<div class="crawl-results-heading"><div><strong>' + crawlResults.length +
      ' empresa(s) encontrada(s)</strong><p>Dados de fontes abertas e pesquisa adicional quando a integração OpenAI está ativada.</p></div><span>' +
      escapeHtml(payload.provider || "Coleta pública") + '</span></div>' + aiBanner +
      '<div class="crawl-results-grid">' + cards.join("") + '</div>' +
      (payload.pagesSkipped ? '<p class="crawl-skipped">' + payload.pagesSkipped + ' página(s) ignorada(s) por bloqueio, indisponibilidade ou formato incompatível.</p>' : '') +
      (payload.attribution ? '<p class="crawl-attribution">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a> · ODbL</p>' : '');
  }

  function saveCrawledLead(index) {
    const item = crawlResults[index];
    if (!item) return;
    const normalizedWebsite = String(item.website || "").replace(/\/$/, "").toLowerCase();
    const duplicate = leads.find(function (lead) {
      const sameWebsite = lead.website && lead.website.replace(/\/$/, "").toLowerCase() === normalizedWebsite;
      const samePhone = item.phone && lead.phone && lead.phone.replace(/\D/g, "") === item.phone.replace(/\D/g, "");
      const sameSource = item.sourceUrl && lead.sourceUrl && lead.sourceUrl === item.sourceUrl;
      return sameWebsite || samePhone || sameSource;
    });
    if (duplicate) { toast("Este negócio já está cadastrado no CRM."); return; }
    const city = byId("searchCity").value.trim();
    const state = byId("searchState").value;
    const notes = [
      item.notes || "",
      item.address ? "Endereço publicado: " + item.address : "",
      "Coletado em: " + new Date(item.collectedAt || Date.now()).toLocaleString("pt-BR"),
      "Fonte original: " + (item.sourceUrl || item.website),
      item.source ? "Origem dos dados: " + item.source : "",
      item.legalName ? "Razão social: " + item.legalName : "",
      item.cnpj ? "CNPJ identificado: " + item.cnpj + (item.cnpjStatus ? " · Situação: " + item.cnpjStatus : "") : "",
      item.cnae ? "Atividade cadastral: " + item.cnae : "",
      Array.isArray(item.opportunities) && item.opportunities.length ? "Oportunidades para revisar:\n" + item.opportunities.map(function (opportunity) { return "- " + opportunity.title + ": " + opportunity.reason; }).join("\n") : ""
    ].filter(Boolean).join("\n");
    leads.unshift({
      id: id(), name: item.name || "Empresa sem nome identificado",
      segment: byId("searchTerm").value.trim(), city: city,
      state: state === "Outro" ? (item.state || "") : (item.state || state), phone: item.phone || "", email: item.email || "",
      instagram: item.instagram || "", website: item.website || "",
      sourceUrl: item.sourceUrl || item.website || "", websiteStatus: item.website ? "yes" : "unknown",
      instagramActive: "unknown", bioLink: "unknown",
      publishesFrequently: "unknown", opportunityHints: (item.opportunities || []).map(function (opportunity) { return opportunity.title; }).join(" | "),
      cnpj: item.cnpj || "", legalName: item.legalName || "", cnpjStatus: item.cnpjStatus || "", status: "new", followUp: "", notes: notes,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    });
    saveLeads();
    renderCrawlResults({ results: crawlResults, provider: "Coleta pública" });
    toast("Lead salvo no CRM. Revise os dados antes do contato.");
  }

  async function runProspecting(event) {
    event.preventDefault();
    const query = byId("searchTerm").value.trim();
    const city = byId("searchCity").value.trim();
    const state = byId("searchState").value;
    const urls = byId("directUrls").value.split(/\r?\n/).map(function (value) { return value.trim(); }).filter(Boolean);
    if (!urls.length && !query) { setCrawlStatus("Informe um segmento ou cole URLs públicas.", true); return; }
    if (urls.length > 8) { setCrawlStatus("O limite é de 8 URLs por coleta.", true); return; }

    const button = byId("runProspecting");
    button.disabled = true;
    button.textContent = "Coletando dados...";
    byId("crawlResults").hidden = true;
    setCrawlStatus(urls.length ? "Verificando URLs, robots.txt e páginas de contato..." : "Consultando negócios cadastrados no OpenStreetMap...");

    const focusHints = {
      "no-site": "empresa local telefone contato presença digital",
      "no-instagram": "empresa local redes sociais contato",
      "no-bio-link": "empresa Instagram contato",
      social: "empresa redes sociais publicações",
      art: "empresa Instagram conteúdo visual"
    };
    const opportunityType = byId("opportunityType").value;
    const searchQuery = query;
    try {
      const response = await fetch("/.netlify/functions/prospect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: searchQuery,
          city: city,
          state: state === "Outro" ? "" : state,
          opportunityType: opportunityType,
          urls: urls,
          limit: 8,
          enableAiResearch: byId("enableAiResearch").checked
        })
      });
      const payload = await response.json().catch(function () { return {}; });
      if (!response.ok) throw new Error(payload.error || "Falha na coleta (HTTP " + response.status + ").");
      renderCrawlResults(payload);
      const aiSummary = payload.aiResearch && payload.aiResearch.status === "completed"
        ? " A IA analisou " + payload.aiResearch.researchedCount + " empresa(s) com " + payload.aiResearch.searchCalls + " chamada(s) de busca web."
        : payload.aiResearch && payload.aiResearch.status === "not_configured"
          ? " Para ativar a pesquisa automática, adicione OPENAI_API_KEY nas variáveis do Netlify e publique novamente."
          : "";
      setCrawlStatus((payload.totalFound
        ? payload.totalFound + " negócio(s) encontrado(s). Nenhum lead foi salvo automaticamente."
        : (payload.message || "A coleta terminou sem encontrar empresas.")) + aiSummary);
    } catch (error) {
      setCrawlStatus(error.message || "Falha ao executar a coleta.", true);
      byId("crawlResults").hidden = true;
    } finally {
      button.disabled = false;
      button.textContent = "⌕ Pesquisar e coletar dados";
    }
  }

  function handleCrawlSave(event) {
    const button = event.target.closest("[data-save-crawl]");
    if (!button || button.disabled) return;
    saveCrawledLead(Number(button.dataset.saveCrawl));
  }

  function csvCell(value) {
    const text = String(value == null ? "" : value);
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function exportCsv() {
    const columns = ["name", "segment", "city", "state", "phone", "email", "instagram", "website", "sourceUrl", "websiteStatus", "instagramActive", "bioLink", "publishesFrequently", "opportunityHints", "cnpj", "legalName", "cnpjStatus", "status", "followUp", "notes"];
    const lines = [columns.join(",")].concat(leads.map(function (lead) {
      return columns.map(function (column) { return csvCell(lead[column]); }).join(",");
    }));
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "prospector-leads-" + new Date().toISOString().slice(0, 10) + ".csv";
    anchor.click();
    URL.revokeObjectURL(url);
    toast("Arquivo CSV exportado.");
  }

  function parseCsv(text) {
    const rows = [];
    let row = [], field = "", quoted = false;
    for (let i = 0; i < text.length; i++) {
      const char = text[i], next = text[i + 1];
      if (char === '"' && quoted && next === '"') { field += '"'; i++; }
      else if (char === '"') quoted = !quoted;
      else if (char === "," && !quoted) { row.push(field); field = ""; }
      else if ((char === "\n" || char === "\r") && !quoted) {
        if (char === "\r" && next === "\n") i++;
        row.push(field); rows.push(row); row = []; field = "";
      } else field += char;
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (item) { return item.some(function (value) { return value.trim(); }); });
  }

  function importCsv(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      const rows = parseCsv(String(reader.result || "").replace(/^\uFEFF/, ""));
      if (rows.length < 2) { toast("O CSV não contém linhas para importar."); return; }
      const headers = rows.shift().map(function (header) { return header.trim().toLowerCase(); });
      const required = ["name"];
      if (!required.every(function (key) { return headers.includes(key); })) {
        toast("CSV inválido: inclua uma coluna chamada name.");
        return;
      }
      let imported = 0;
      rows.forEach(function (values) {
        const item = {};
        headers.forEach(function (header, index) { item[header] = (values[index] || "").trim(); });
        if (!item.name) return;
        leads.unshift({
          id: id(), name: item.name, segment: item.segment || "", city: item.city || "", state: item.state || "",
          phone: item.phone || "", email: item.email || "", instagram: item.instagram || "", website: item.website || "", sourceUrl: item.sourceurl || "",
          websiteStatus: item.websitestatus || "unknown",
          instagramActive: item.instagramactive || "unknown", bioLink: item.biolink || "unknown",
          publishesFrequently: item.publishesfrequently || "unknown", opportunityHints: item.opportunityhints || "",
          cnpj: item.cnpj || "", legalName: item.legalname || "", cnpjStatus: item.cnpjstatus || "",
          status: STATUS[item.status] ? item.status : "new", followUp: item.followup || "", notes: item.notes || "",
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
        });
        imported++;
      });
      saveLeads();
      toast(imported + " lead(s) importado(s).");
    };
    reader.onerror = function () { toast("Não foi possível ler o arquivo CSV."); };
    reader.readAsText(file, "UTF-8");
  }

  function handleLeadAction(event) {
    const button = event.target.closest("[data-edit]");
    if (!button) return;
    const lead = leads.find(function (item) { return item.id === button.dataset.edit; });
    if (lead) openModal(lead);
  }

  function handleTemplateAction(event) {
    const button = event.target.closest("[data-template]");
    if (!button) return;
    byId("messageProduct").value = button.dataset.template;
    setDemoForProduct();
    generateMessage();
    go("messages");
  }

  function downloadCsvTemplate() {
    const sample = "name,segment,city,state,phone,instagram,website,websiteStatus,instagramActive,bioLink,publishesFrequently,status,followUp,notes\nEmpresa Exemplo,Comércio,Juiz de Fora,MG,,,,no,no,no,no,new,,Sem site e sem Instagram ativo";
    const url = URL.createObjectURL(new Blob(["\uFEFF" + sample], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "modelo-importacao-prospector.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function bindEvents() {
    document.querySelectorAll("[data-view]").forEach(function (button) { button.addEventListener("click", function () { go(button.dataset.view); }); });
    document.querySelectorAll("[data-go]").forEach(function (button) { button.addEventListener("click", function () { go(button.dataset.go); }); });
    byId("quickAdd").addEventListener("click", function () { openModal(); });
    byId("addLeadFromList").addEventListener("click", function () { openModal(); });
    byId("closeLeadModal").addEventListener("click", closeModal);
    byId("cancelLead").addEventListener("click", closeModal);
    byId("leadModal").addEventListener("click", function (event) { if (event.target === byId("leadModal")) closeModal(); });
    byId("leadForm").addEventListener("submit", saveLead);
    ["leadWebsite", "leadWebsiteStatus", "leadInstagram", "leadInstagramActive", "leadBioLink", "leadPublishesFrequently", "leadNotes"].forEach(function (field) {
      byId(field).addEventListener("input", updateRecommendations);
      byId(field).addEventListener("change", updateRecommendations);
    });
    byId("leadTableBody").addEventListener("click", handleLeadAction);
    ["leadSearch", "statusFilter", "productFilter"].forEach(function (field) { byId(field).addEventListener("input", renderLeadTable); });
    byId("clearFilters").addEventListener("click", function () { byId("leadSearch").value = ""; byId("statusFilter").value = ""; byId("productFilter").value = ""; renderLeadTable(); });
    byId("prospectForm").addEventListener("submit", runProspecting);
    byId("crawlResults").addEventListener("click", handleCrawlSave);
    byId("exportCsv").addEventListener("click", exportCsv);
    byId("settingsExport").addEventListener("click", exportCsv);
    byId("csvInput").addEventListener("change", function (event) { importCsv(event.target.files[0]); event.target.value = ""; });
    byId("settingsCsvInput").addEventListener("change", function (event) { importCsv(event.target.files[0]); event.target.value = ""; });
    byId("messageLead").addEventListener("change", fillMessageFromLead);
    byId("messageProduct").addEventListener("change", function () { setDemoForProduct(); generateMessage(); });
    byId("generateMessage").addEventListener("click", generateMessage);
    byId("messagePreview").addEventListener("input", updateMessageLength);
    byId("copyMessage").addEventListener("click", function () {
      const text = byId("messagePreview").value;
      if (!text) { toast("Gere uma mensagem antes de copiar."); return; }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { toast("Mensagem copiada."); }).catch(function () { byId("messagePreview").select(); document.execCommand("copy"); toast("Mensagem copiada."); });
      else { byId("messagePreview").select(); document.execCommand("copy"); toast("Mensagem copiada."); }
    });
    byId("templateCards").addEventListener("click", handleTemplateAction);
    byId("saveSettings").addEventListener("click", function () {
      settings = { lynk3: byId("demoLynk3").value.trim(), site: byId("demoSite").value.trim(), social: byId("demoSocial").value.trim(), templates: byId("demoTemplates").value.trim() };
      saveSettings();
      setDemoForProduct();
      toast("Configurações salvas neste navegador.");
    });
    byId("clearAll").addEventListener("click", function () {
      if (!leads.length) { toast("Não há leads para apagar."); return; }
      if (window.confirm("Apagar todos os leads deste navegador? Esta ação não pode ser desfeita.")) { leads = []; saveLeads(); toast("Todos os leads foram apagados."); }
    });
    byId("mobileMenu").addEventListener("click", function () { byId("sidebar").classList.toggle("open"); });
    document.addEventListener("keydown", function (event) { if (event.key === "Escape") closeModal(); });
  }

  function init() {
    renderAll();
    renderTemplateCards();
    renderSettings();
    bindEvents();
    setDemoForProduct();
    generateMessage();
    if (!leads.length) {
      // No fabricated business records: the CRM starts empty.
      renderDashboard();
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();