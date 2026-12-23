type Text = { ru: string; en: string; kk: string };
export type McpCard = { id: string; name: string; endpoint: string; kind: "web" | "code" | "docs" | "money"; about: Text; example: Text; home: string };

/** Public servers that answer without an account. Each one only looks things up,
 * so tools their owners left unmarked count as reading. Their state is checked
 * live by our own server before it is shown. */
export const MCP_GALLERY: readonly McpCard[] = [
  {
    id: "exa", name: "Exa", endpoint: "https://mcp.exa.ai/mcp", kind: "web", home: "https://exa.ai",
    about: { ru: "Поиск в интернете и чтение страниц", en: "Web search and page reading", kk: "Интернеттен іздеу және бет оқу" },
    example: { ru: "Найди через Exa свежие обзоры электромобилей", en: "Use Exa to find recent electric car reviews", kk: "Exa арқылы электромобиль шолуларын тап" },
  },
  {
    id: "parallel", name: "Parallel", endpoint: "https://mcp.parallel.ai/mcp", kind: "web", home: "https://parallel.ai",
    about: { ru: "Второй поиск по сети с выдержками", en: "Another web search with excerpts", kk: "Үзінділері бар тағы бір веб-іздеу" },
    example: { ru: "Проверь через Parallel, когда вышла новая версия Node.js", en: "Use Parallel to check the latest Node.js release", kk: "Parallel арқылы Node.js соңғы нұсқасын тексер" },
  },
  {
    id: "coingecko", name: "CoinGecko", endpoint: "https://mcp.api.coingecko.com/mcp", kind: "money", home: "https://www.coingecko.com",
    about: { ru: "Цены и рынок криптовалют", en: "Crypto prices and market data", kk: "Криптовалюта бағасы мен нарығы" },
    example: { ru: "Сколько сейчас стоит TON по CoinGecko?", en: "What is TON worth on CoinGecko?", kk: "CoinGecko бойынша TON бағасы қанша?" },
  },
  {
    id: "deepwiki", name: "DeepWiki", endpoint: "https://mcp.deepwiki.com/mcp", kind: "code", home: "https://deepwiki.com",
    about: { ru: "Вопросы по любому открытому репозиторию GitHub", en: "Questions about any public GitHub repository", kk: "Кез келген ашық GitHub репозиторийі туралы сұрақ" },
    example: { ru: "Спроси DeepWiki, как устроен facebook/react", en: "Ask DeepWiki how facebook/react is built", kk: "DeepWiki-ден facebook/react құрылымын сұра" },
  },
  {
    id: "context7", name: "Context7", endpoint: "https://mcp.context7.com/mcp", kind: "code", home: "https://context7.com",
    about: { ru: "Свежая документация библиотек и примеры кода", en: "Current library docs and code examples", kk: "Кітапханалардың жаңа құжаттамасы мен код мысалдары" },
    example: { ru: "Покажи через Context7 пример роутинга в Next.js", en: "Use Context7 for a Next.js routing example", kk: "Context7 арқылы Next.js маршруттау мысалын көрсет" },
  },
  {
    id: "microsoft-learn", name: "Microsoft Learn", endpoint: "https://learn.microsoft.com/api/mcp", kind: "docs", home: "https://learn.microsoft.com",
    about: { ru: "Официальная документация Microsoft и Azure", en: "Official Microsoft and Azure docs", kk: "Microsoft пен Azure ресми құжаттамасы" },
    example: { ru: "Найди в Microsoft Learn, как настроить WSL", en: "Find WSL setup in Microsoft Learn", kk: "Microsoft Learn-нен WSL баптауын тап" },
  },
  {
    id: "cloudflare-docs", name: "Cloudflare Docs", endpoint: "https://docs.mcp.cloudflare.com/mcp", kind: "docs", home: "https://developers.cloudflare.com",
    about: { ru: "Справка по DNS, Workers и другим сервисам Cloudflare", en: "Help for DNS, Workers and other Cloudflare services", kk: "DNS, Workers және басқа Cloudflare қызметтері анықтамасы" },
    example: { ru: "Как по Cloudflare Docs подключить свой домен?", en: "How do Cloudflare Docs say to add a domain?", kk: "Cloudflare Docs бойынша доменді қалай қосамын?" },
  },
  {
    id: "aws-knowledge", name: "AWS Knowledge", endpoint: "https://knowledge-mcp.global.api.aws/", kind: "docs", home: "https://aws.amazon.com",
    about: { ru: "Документация и новости AWS", en: "AWS documentation and news", kk: "AWS құжаттамасы мен жаңалықтары" },
    example: { ru: "Что AWS Knowledge пишет про лимиты S3?", en: "What does AWS Knowledge say about S3 limits?", kk: "AWS Knowledge S3 шектеулері туралы не дейді?" },
  },
];

export const galleryCard = (endpoint: string) => MCP_GALLERY.find((card) => card.endpoint === endpoint);

/** One line for the planner, so it knows what a connection is for. */
export function describeMcp(row: { label?: string; url: string; enabledTools?: readonly string[] }): string {
  const about = galleryCard(row.url)?.about.en
    ?? (row.enabledTools ?? []).filter((name) => /^[\w.-]{2,40}$/.test(name)).slice(0, 6).join(", ");
  return `${row.label || ""}${about ? ` — ${about}` : ""}`;
}

export type McpCardState = { id: string; state: "ok" | "down" | "checking"; tools: number; checkedAt: string | null };
