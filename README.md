# Prospector

CRM de prospecção para vender sites, páginas Lynk3, design gráfico, social media e pacotes de artes.

## Custo: sem APIs pagas

A descoberta de negócios usa OpenStreetMap Overpass, sem chave, cadastro, cartão ou assinatura. O crawler próprio visita sites públicos listados nos registros para tentar complementar os dados.

A aplicação não usa Brave Search API e não depende de qualquer chave paga para pesquisar. A análise de presença digital agora classifica os sinais encontrados e apresenta as oportunidades como sugestões que exigem revisão — nunca transforma ausência de informação em prova de ausência de site ou rede social.

### Fonte gratuita e limites

O endpoint atual é o Overpass da América do Sul operado por ovp.dresel.systems:
`https://ovp.dresel.systems/api-sa/interpreter`

- Sem registro ou chave de API.
- Uso comercial permitido.
- Máximo de 4 consultas paralelas por IP e região.
- É um serviço comunitário operado privadamente, sem SLA; pode ficar lento, limitar consultas ou sair do ar.
- Manter consultas por município, pequenas e sem repetição desnecessária.
- A base é atualizada regularmente, em geral no dia seguinte.
- Atribuição obrigatória: © OpenStreetMap contributors, ODbL.

Consulte as [informações do servidor](https://ovp.dresel.systems/en/) e a [política de uso justo](https://ovp.dresel.systems/en/faq.html). Como contingência, o sistema usa a instância global https://overpass-api.de/api/interpreter, também sujeita às regras de uso justo.

## Rodar localmente

A interface estática pode ser aberta pelo `index.html`. Para testar a Netlify Function, instale o Netlify CLI e execute `netlify dev` na raiz do projeto.

## Publicar no Netlify

Conecte o repositório `ytheprogrammer/prospector` ao Netlify:

- **Branch:** `main`
- **Base directory:** vazio
- **Build command:** definido no `netlify.toml`
- **Publish directory:** `dist`

O build copia apenas a interface para `dist`, mantendo as Netlify Functions fora do diretório público.

## Como a coleta funciona

A função `netlify/functions/prospect.mjs`:

1. Consulta negócios comerciais mapeados no OpenStreetMap para o município informado.
2. Filtra categorias de acordo com o segmento: lojas, escritórios, clínicas, restaurantes, imobiliárias, beleza, oficinas, hotéis e outros.
3. Extrai tags públicas já cadastradas no mapa: nome, categoria, telefone, e-mail, endereço, website e links sociais.
4. Quando há site, tenta enriquecer até 4 resultados visitando a página inicial e uma página de contato, se encontrada.
5. Procura links sociais no HTML e em sameAs do Schema.org: Instagram, Facebook, LinkedIn, TikTok e YouTube.
6. Se um CNPJ numérico válido estiver publicado no site, consulta a BrasilAPI para recuperar somente dados cadastrais da empresa (razão social, situação, CNAE e contatos comerciais). O Prospector não importa dados de sócios/administradores.
7. Classifica presença digital em encontrado, não localizado e não verificado, além de sugerir oportunidades comerciais com justificativa.
8. Se o Overpass regional falhar, tenta uma segunda instância pública para evitar falha total.
9. Verifica robots.txt, limita tamanho, redirecionamentos, portas e endereços de destino, e não acessa áreas autenticadas.
10. Mostra os resultados para revisão; você decide quais entram no CRM.

A função limita cada pesquisa a 8 resultados, enriquece no máximo 4 sites por pesquisa e aceita até 8 URLs diretas. Há limite de 4 chamadas por minuto por IP configurado na Netlify Function. Consultas à BrasilAPI só ocorrem quando um CNPJ válido é encontrado no conteúdo público; o serviço externo pode ficar indisponível ou limitar requisições.

## Cobertura e limitações

- A cobertura depende de colaboradores terem cadastrado o estabelecimento no OpenStreetMap. Nem toda empresa da cidade estará lá.
- A busca é feita por município. Não fazemos varredura de estado ou país inteiro, pois isso geraria consultas pesadas em infraestrutura comunitária.
- A ausência de site, telefone ou Instagram no OpenStreetMap significa apenas que o campo não foi cadastrado; não prova que a empresa não possua esse recurso.
- A existência de um link de perfil não comprova que a conta esteja ativa. O link na bio e a frequência de publicações não são inferidos; permanecem como não verificados.
- Não localizado significa apenas que as fontes consultadas não apresentaram o dado. Não equivale a não possui.
- A consulta BrasilAPI depende de CNPJ já publicado no site ou no OpenStreetMap. O endpoint documentado é /cnpj/v1/{cnpj} e pode ficar indisponível; nenhuma consulta é feita em massa.
- Não raspamos diretamente Google Maps ou Instagram.
- Resultados podem estar incompletos, desatualizados ou sem dados de contato.
- O crawler pode pular páginas que bloqueiem bots, exijam login, não sejam HTML ou estejam indisponíveis.
- Os dados devem ser revisados antes de qualquer contato.

## Privacidade e LGPD

Dados publicamente acessíveis ainda podem ser dados pessoais. Use apenas informações comerciais necessárias, verifique a pertinência do contato, mantenha a origem e a data da coleta, respeite pedidos de oposição/descadastro e exclua registros quando necessário. A ferramenta não determina sozinha a base legal de tratamento.

Consulte o [guia da ANPD sobre legítimo interesse](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia_legitimo_interesse.pdf).

## Serviços cadastrados

| Serviço | Implantação / preço | Recorrência |
|---|---:|---:|
| Lynk3 — página de links | R$ 50 | R$ 10/mês |
| Site básico | R$ 500 | R$ 100/mês |
| Design + Social Media | R$ 500/mês | Plano mensal |
| Pacote de artes prontas e editáveis | R$ 50 | Acesso vitalício |
| Pacote de artes personalizado | R$ 100 | Pagamento único |

## Armazenamento atual

Os leads e configurações continuam salvos no `localStorage` do navegador. A coleta roda no Netlify Function, mas o CRM ainda não sincroniza entre dispositivos ou usuários. Não use esta versão como banco central de uma equipe.


## Projetos gratuitos e open source avaliados

Estes projetos foram avaliados como complementos possíveis. Nem todos foram integrados: alguns exigem infraestrutura própria ou pesquisam identificadores, não empresas.

| Projeto | Licença / acesso | Uso possível no Prospector | Decisão |
|---|---|---|---|
| [BrasilAPI](https://github.com/BrasilAPI/BrasilAPI) | Código MIT; endpoint público de CNPJ documentado | Complementar o cadastro empresarial quando o site já publica um CNPJ | Integrado de forma pontual, sem coletar quadro societário |
| [OpenStreetMap / Overpass](https://wiki.openstreetmap.org/wiki/Overpass_API) | Dados abertos ODbL; instâncias públicas sem chave | Descoberta local de estabelecimentos | Fonte principal e instância alternativa |
| [SearXNG](https://github.com/searxng/searxng) | AGPL-3.0; software livre self-hosted | Busca web agregada por nome da empresa e cidade | Não integrado: exige uma instância própria estável; instâncias públicas aleatórias não são uma dependência confiável |
| [Maigret](https://github.com/soxoj/maigret) | MIT | Procurar contas quando um nome de usuário/handle já é conhecido | Não executar automaticamente com o nome da empresa: pode gerar homônimos e falsos positivos |
| [Sherlock](https://github.com/sherlock-project/sherlock) | MIT | Alternativa para procurar um username em plataformas | Não integrado pelo mesmo motivo; não prova que conta encontrada pertence ao negócio |
| [Crawl4AI](https://github.com/unclecode/crawl4ai) | Apache-2.0; crawler Python/Playwright | Renderizar páginas que dependem de JavaScript e extrair conteúdo mais rico | Possível serviço separado no futuro; pesado para a Netlify Function atual |
| [Scrapy](https://github.com/scrapy/scrapy) | BSD-3-Clause; framework Python | Crawls grandes e pipelines de extração | Não integrado: exigiria processo/infraestrutura Python e seria excessivo para a busca municipal atual |

### Limites e responsabilidade

Open source não significa que um serviço hospedado por terceiros tenha disponibilidade garantida. A licença do código também não substitui os termos da fonte de dados. Não use instâncias públicas de busca ou de geocodificação em alto volume. A coleta do Prospector continua pequena, por município, limitada e sujeita a robots.txt, atribuição e revisão humana.


## Investigação externa de presença digital

A classificação automática não deve afirmar que um negócio não tem site ou rede social apenas porque o OpenStreetMap não tem esses campos. Por isso, os cartões diferenciam:

- Encontrado: link identificado em um cadastro ou site efetivamente analisado.
- Não consta no OpenStreetMap: o dado não está cadastrado na fonte cartográfica.
- Não encontrado no site analisado: a página pública visitada não apontou aquele perfil.
- Não verificado: não houve fonte suficiente para confirmar.

Os cartões também incluem atalhos para abrir pesquisas manuais no Google por nome da empresa, cidade, Instagram e Facebook. Os resultados dessas pesquisas não são capturados nem importados automaticamente.

### Busca web automatizada: opção open source avaliada

O projeto [WebSearchFree](https://github.com/drmikecrypto/WebSearchFree) é MIT e oferece um endpoint HTTP local (POST /search) que agrega DuckDuckGo HTML, Brave Search HTML e Wikipedia, sem chave própria. É auto-hospedado: o código não oferece um serviço de busca hospedado com SLA. O tráfego ainda depende das páginas e mecanismos de terceiros, portanto pode sofrer bloqueios e mudanças.

Não conectamos uma instância pública compartilhada. Uma integração real deve apontar para uma instância própria e protegida por token; o endpoint padrão do projeto não oferece autenticação HTTP pronta. Isso evita deixar um serviço de busca aberto para consumo por qualquer pessoa.

O Render possui hospedagem Docker gratuita para testes, mas as instâncias gratuitas desligam após 15 minutos sem tráfego, podem ser reiniciadas e não são recomendadas pelo próprio Render para aplicações de produção. A primeira consulta após o desligamento pode demorar cerca de um minuto. Consulte [limitações oficiais do plano gratuito](https://render.com/docs/free).

O Google Custom Search JSON API não é uma alternativa de entrada: está fechado para novos clientes e o Google informa encerramento para clientes existentes em 1º de janeiro de 2027. Consulte a [documentação oficial](https://developers.google.com/custom-search/v1/overview).
