# Prospector

CRM de prospecção para vender sites, páginas Lynk3, design gráfico, social media e pacotes de artes.

## Rodar localmente

A interface estática pode ser aberta pelo `index.html`. Para testar a função de coleta, instale o Netlify CLI e execute `netlify dev` na raiz do projeto. A busca automática depende da variável `BRAVE_SEARCH_API_KEY`; a coleta por URLs públicas coladas manualmente funciona sem essa chave.

## Publicar no Netlify

Conecte o repositório `ytheprogrammer/prospector` ao Netlify:

- **Branch:** `main`
- **Base directory:** vazio
- **Build command:** definido no `netlify.toml`
- **Publish directory:** `dist`

O build copia apenas os arquivos estáticos necessários para `dist`, mantendo as Netlify Functions fora do diretório público.

## Ativar descoberta automática pela web

1. Crie uma chave na [Brave Search API](https://api-dashboard.search.brave.com/).
2. No Netlify, abra **Site configuration → Environment variables**.
3. Crie `BRAVE_SEARCH_API_KEY` com sua chave.
4. Garanta que o escopo inclua **Functions**.
5. Faça um novo deploy.

A Brave publica cobrança de US$ 5 por 1.000 solicitações de Web Search e crédito mensal grátis sujeito ao plano. Confira os valores atuais no provedor antes de usar em volume: https://brave.com/search/api/

Sem a chave, o rastreador ainda funciona quando você cola URLs públicas no formulário.

## Como a coleta funciona

A função `netlify/functions/prospect.mjs`:

1. Usa a Brave Search API para encontrar URLs de sites empresariais públicos, quando a chave está configurada.
2. Não guarda títulos nem snippets retornados pela busca. Usa as URLs para visitar as páginas originais das empresas.
3. Verifica `robots.txt` antes de acessar a página inicial e a página de contato.
4. Aceita apenas HTTP/HTTPS em servidores públicos, bloqueia endereços locais, portas incomuns e redirecionamentos para outros domínios.
5. Limita a pesquisa a 8 sites, com até 3 acessos concorrentes, tamanho e tempo máximos por página.
6. Extrai nome, telefone, e-mail comercial genérico, endereço estruturado, descrição e links sociais publicados no próprio site.
7. Mostra os resultados para revisão. O usuário escolhe quais leads salvar no CRM.

A função aplica limite de 8 chamadas por IP por minuto. Ela não envia mensagens comerciais.

## Limites deliberados

- Não faz scraping de conteúdo do Google Maps nem de páginas do Instagram.
- Não contorna login, cookies de sessão, CAPTCHA, bloqueios ou áreas privadas.
- A ausência de um link social no site não prova que a empresa não possua Instagram.
- Empresas sem site podem não ser encontradas por esta estratégia, exceto quando há uma página pública de diretório que possa ser informada para rastreamento.
- Algumas páginas bloqueiam bots, exigem JavaScript, não são HTML ou não publicam dados de contato; nesses casos, podem ser ignoradas ou retornar poucos campos.
- Os dados devem ser revisados antes de qualquer contato.

## Privacidade e LGPD

Dados publicamente acessíveis ainda podem ser dados pessoais. Use apenas informações comerciais necessárias, verifique a pertinência do contato, mantenha a origem e a data da coleta, respeite pedidos de oposição/descadastro e exclua registros quando necessário. A ferramenta não determina sozinha a base legal de tratamento.

Consulte o [guia da ANPD sobre legítimo interesse](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia_legitimo_interesse.pdf) e avalie cada uso comercial.

## Serviços cadastrados

| Serviço | Implantação / preço | Recorrência |
|---|---:|---:|
| Lynk3 — página de links | R$ 50 | R$ 10/mês |
| Site básico | R$ 500 | R$ 100/mês |
| Design + Social Media | R$ 500/mês | Plano mensal |
| Pacote de artes prontas e editáveis | R$ 50 | Acesso vitalício |
| Pacote de artes personalizado | R$ 100 | Pagamento único |

## Armazenamento atual

Os leads e as configurações continuam salvos no `localStorage` do navegador. A coleta roda no Netlify Function, mas o CRM ainda não sincroniza entre dispositivos ou usuários. Não use esta versão como banco central de uma equipe.
