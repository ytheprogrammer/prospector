# Prospector

CRM leve para prospecção de clientes de sites, páginas Lynk3, design gráfico e social media.

## Rodar localmente

Não há dependências ou etapa de build.

1. Baixe ou clone este repositório.
2. Abra \`index.html\` no navegador ou use uma extensão como Live Server.
3. Cadastre leads, teste as mensagens e configure seus links de demonstração.

## Publicar no Netlify

O projeto está preparado para publicação estática:

- **Base directory:** deixe vazio (raiz do repositório).
- **Build command:** deixe vazio.
- **Publish directory:** \`.\` (raiz do repositório).

O arquivo \`netlify.toml\` já define o diretório publicado. Conecte o repositório \`ytheprogrammer/prospector\` ao Netlify e publique a branch \`main\`.

## O que existe nesta primeira versão

- Dashboard com indicadores e funil comercial.
- CRM de leads com cadastro, edição, filtros e etapas.
- Pesquisa assistida que abre consultas no Google, Google Maps e busca de perfis públicos do Instagram via Google.
- Classificação inicial de oportunidades e recomendação de serviços.
- Mensagens comerciais editáveis, prontas para copiar.
- Catálogo de serviços e preços.
- Importação e exportação CSV.
- Configuração dos links de demonstração.

## Serviços cadastrados

| Serviço | Implantação / preço | Recorrência |
|---|---:|---:|
| Lynk3 — página de links | R$ 50 | R$ 10/mês |
| Site básico | R$ 500 | R$ 100/mês |
| Design + Social Media | R$ 500/mês | Plano mensal |
| Pacote de artes prontas e editáveis | R$ 50 | Acesso vitalício |
| Pacote de artes personalizado | R$ 100 | Pagamento único |

## Limitações e próximos passos

Esta versão é um MVP estático. Os leads e configurações são salvos no \`localStorage\` do navegador usado; não há sincronização entre dispositivos ou usuários, autenticação ou banco de dados central.

A tela de prospecção abre buscas públicas para revisão manual. Ela **não** faz scraping automático do Google/Maps ou Instagram nem envia mensagens. Integrações futuras devem usar APIs e provedores autorizados, respeitar os termos de cada plataforma e aplicar controles de privacidade e LGPD.

Próximas etapas sugeridas:
1. Persistência centralizada com banco de dados e autenticação.
2. Integração de pesquisa com fontes/APIs permitidas.
3. Importação de dados enriquecidos e deduplicação de empresas.
4. Histórico de contatos, tarefas e lembretes.
5. Geração de páginas de demonstração personalizadas.
