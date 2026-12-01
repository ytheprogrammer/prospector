# Prospector

CRM de prospecção para vender sites, páginas Lynk3, design gráfico, social media e pacotes de artes.

## Custo: sem APIs pagas

A descoberta de negócios usa OpenStreetMap Overpass, sem chave, cadastro, cartão ou assinatura. O crawler próprio visita sites públicos listados nos registros para tentar complementar os dados.

A aplicação não usa Brave Search API e não depende de qualquer chave paga para pesquisar.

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

Consulte as [informações do servidor](https://ovp.dresel.systems/en/) e a [política de uso justo](https://ovp.dresel.systems/en/faq.html).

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
4. Quando há site, tenta enriquecer um pequeno grupo de resultados visitando a página inicial e uma página de contato, se encontrada.
5. Verifica `robots.txt`, limita tamanho, redirecionamentos, portas e endereços de destino, e não acessa áreas autenticadas.
6. Mostra os resultados para revisão; você decide quais entram no CRM.

A função limita cada pesquisa a 8 resultados, enriquece no máximo 6 sites por pesquisa e aceita até 8 URLs diretas. Há limite de 4 chamadas por minuto por IP configurado na Netlify Function.

## Cobertura e limitações

- A cobertura depende de colaboradores terem cadastrado o estabelecimento no OpenStreetMap. Nem toda empresa da cidade estará lá.
- A busca é feita por município. Não fazemos varredura de estado ou país inteiro, pois isso geraria consultas pesadas em infraestrutura comunitária.
- A ausência de site, telefone ou Instagram no OpenStreetMap significa apenas que o campo não foi cadastrado; não prova que a empresa não possua esse recurso.
- Não detectamos automaticamente se um perfil está ativo ou se tem link na bio. Isso exige verificação nas plataformas ou dados autorizados.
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
