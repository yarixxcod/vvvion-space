import { createHash } from "node:crypto";
import { getSql } from "@/lib/db";
import { queryConversationPage } from "@/lib/ai/chat-reads.server";
import { queryAgentMessages } from "@/lib/social/agent-messages.server";
import { queryPosts } from "@/lib/social/feed";
import { EMPTY_FEED_QUERY } from "@/lib/social/feed-query";
import { shopCatalog } from "@/lib/pay/shop.server";
import { readWalletBalance } from "@/lib/pay/topup.server";
import { authorizeMobile } from "./authorize.server";
import { MobileError, mobileGet, mobilePage, pageFrom } from "./http";

const screens = ["calendar", "conversations", "notifications", "feed", "shop", "profile"] as const;
type Endpoint = "config" | Exclude<(typeof screens)[number], "calendar">;

const read = {
  config() {
    const enabled = new Set((process.env.MOBILE_NATIVE_SCREENS ?? "").split(",").map((key) => key.trim()));
    const version = process.env.MOBILE_MIN_APP_VERSION?.trim() ?? "";
    return {
      minAppVersion: /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version) ? version : "3.0.8",
      screens: Object.fromEntries(screens.map((key) => [key, enabled.has(key)])),
    };
  },
  async conversations(user: { id: string }, url: URL) {
    const q = url.searchParams.get("q")?.trim() ?? "";
    if (q.length > 160) throw new MobileError("bad_query");
    const scope = "conversations:" + createHash("sha256").update(q).digest("base64url");
    const page = pageFrom(url, scope);
    const rows = await queryConversationPage(await getSql(), user.id, page, q);
    return mobilePage(rows, page.limit, scope, (row) => row);
  },
  async notifications(user: { id: string }, url: URL) {
    const page = pageFrom(url, "notifications");
    const rows = await queryAgentMessages(await getSql(), user.id, page.limit + 1, page.cursor);
    return mobilePage(rows, page.limit, "notifications", (row) => row);
  },
  async feed(user: { id: string }, url: URL) {
    const page = pageFrom(url, "feed");
    const { posts, hasMore } = await queryPosts(user.id, EMPTY_FEED_QUERY, page);
    return mobilePage(posts, page.limit, "feed", (row) => ({ at: row.createdAt, id: row.id }), hasMore);
  },
  async profile(user: { id: string; name: string; image?: string | null }) {
    return { id: user.id, name: user.name, image: user.image ?? null, vubliBalance: await readWalletBalance(user.id) };
  },
  async shop(_user: { id: string }, url: URL) {
    const page = pageFrom(url, "shop", "sku");
    const { items } = await shopCatalog();
    const rows = items
      .filter((item) => !page.cursor || item.sku > page.cursor.id)
      .sort((a, b) => a.sku === b.sku ? 0 : a.sku < b.sku ? -1 : 1);
    return mobilePage(rows, page.limit, "shop", (row) => ({ at: "", id: row.sku }));
  },
};

export function mobileRead(request: Request, endpoint: Endpoint) {
  return mobileGet(request, authorizeMobile, read[endpoint], endpoint === "config" || endpoint === "shop");
}
