import { getSql } from "@/lib/db";
import { splitChat } from "@/lib/screen/mark";
import { deskId } from "@/lib/social/circle-desk";
import { deletePostOf, queryPosts, sharePostOf, threadOf, type FeedPost } from "@/lib/social/feed";
import { parseFeedQuery } from "@/lib/social/feed-query";
import { postTree } from "@/lib/social/post-tree";
import { reasonOf } from "@/lib/social/support-core";
import { cardsFor, reader, spoken } from "./circle.server";
import { mobileError, mobileErrorReply, mobileJson, mobileMutationAllowed } from "./http.server";

/** A page for a phone: a rich post is up to 20 000 characters, so a page is shorter than on the site. */
const PAGE = 15;
/** Ten files of 20 MB together and the text around them. */
const PUBLISH_MAX = 21_500_000;

/** Posts as a native screen draws them: the text as a tree, no internal marks, faces with their rings. */
async function drawn(posts: FeedPost[]) {
  const sql = await getSql();
  const parts = posts.map((post) => splitChat(post.body));
  const all = (key: "books" | "posts" | "mega" | "screen") => [...new Set(parts.flatMap((part) => part[key]))];
  const authors = [...new Set(posts.map((post) => post.authorId))];
  const [cards, marks, clips] = await Promise.all([
    cardsFor(sql, { books: all("books"), posts: all("posts"), mega: all("mega"), screen: all("screen") }),
    authors.length ? sql<{ id: string; admin: boolean; premium: boolean }>`
      select u.id, exists(select 1 from members m where m.user_id = u.id and m.role = 'admin') as admin,
        exists(select 1 from premium_grants p where p.user_id = u.id and p.until_at > now()) as premium
      from "user" u where u.id = any(${authors}::text[])` : [],
    all("screen").length ? sql<{ id: string; thumb: string; embed_url: string }>`select id::text as id, thumb, embed_url from screen_videos where id::text = any(${all("screen")}::text[])` : [],
  ]);
  const ring = new Map(marks.map((row) => [row.id, row]));
  const clip = new Map(clips.map((row) => [row.id, row]));
  return posts.map((post, index) => {
    const { text, books, posts: linked, mega, screen } = parts[index]!;
    const nodes = text ? postTree(text) : null;
    return {
      id: post.id, parentId: post.parentId, createdAt: new Date(post.createdAt).toISOString(), mine: post.mine,
      author: { id: post.authorId, name: post.author, image: post.authorImage, admin: ring.get(post.authorId)?.admin === true, premium: ring.get(post.authorId)?.premium === true },
      ...(nodes ? { nodes } : { text }),
      likes: post.likes, liked: post.liked, replies: post.replies,
      files: post.files.map((file) => ({ ...file, url: `/api/post-file/${file.id}` })),
      cards: [...screen, ...mega, ...books, ...linked].flatMap((id) => {
        const card = cards.get(id);
        if (!card) return [];
        const video = clip.get(id);
        const thumb = video?.thumb && /^https:\/\//.test(video.thumb) ? video.thumb : undefined;
        return [{ ...card, ...(thumb ? { thumb } : {}), ...(video ? { embed: video.embed_url } : {}) }];
      }),
    };
  });
}

/** `id` opens one post with its replies, `sources` lists what can be attached, anything else is the feed. */
export async function wallRead(userId: string, query: URLSearchParams) {
  return spoken(async () => {
    const id = query.get("id");
    if (id) return { posts: await drawn(await threadOf(userId, deskId(id))) };
    if (query.get("later") === "1") {
      const rows = await (await import("@/lib/social/later.server")).laterPosts(userId);
      const posts = await drawn(rows.map((row) => row.post));
      return { posts: posts.map((post, index) => ({ ...post, dueAt: rows[index]!.dueAt, plain: splitChat(rows[index]!.post.body).text.replace(/<[^>]*(?:>|$)/g, " ").replace(/\s+/g, " ").trim().slice(0, 400) })) };
    }
    if (query.has("sources")) return { items: await sources(userId, query.get("sources")!) };
    const page = await queryPosts(userId, parseFeedQuery({
      query: query.get("q") ?? "", after: query.get("after") ?? "", before: query.get("before") ?? "", sort: query.get("sort"),
      minLikes: query.get("minLikes"), likedOnly: query.get("liked") === "1", offset: query.get("offset"),
    }), PAGE);
    return { posts: await drawn(page.posts), hasMore: page.hasMore, nextOffset: page.nextOffset };
  });
}

type Source = { id: string; title: string; note: string; mime?: string; bytes?: number; url?: string };
async function sources(userId: string, tab: string): Promise<Source[]> {
  const sql = await getSql();
  // The person's own posts: to send one to a chat.
  if (tab === "mine") {
    const rows = await sql<{ id: string; body: string; at: string }>`select id, body, created_at::text as at from posts where user_id = ${userId} and parent_id is null and hidden_at is null order by created_at desc, id desc limit 60`;
    return rows.map((row) => ({ id: row.id, title: splitChat(row.body).text.replace(/<[^>]*(?:>|$)/g, " ").replace(/[#*_`>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200) || "Запись", note: row.at }));
  }
  if (tab === "book") {
    const { listShelfForActor } = await import("@/lib/books/shelf");
    return (await listShelfForActor(userId, "", false)).map((row) => ({ id: row.id, title: row.title, note: row.author }));
  }
  if (tab === "video") return (await sql<{ id: string; title: string; provider: string }>`select id::text as id, title, provider from screen_videos order by created_at desc, id desc limit 60`).map((row) => ({ id: row.id, title: row.title, note: row.provider }));
  if (tab === "mega") return (await sql<{ id: string; name: string; mime: string | null; bytes: number }>`
    select id::text as id, name, mime, bytes from mega_entries where user_id = ${userId} and kind = 'file' and status = 'ok' order by created_at desc limit 80`)
    .map((row) => ({ id: row.id, title: row.name, note: "Мегадиск", mime: row.mime ?? "", bytes: Number(row.bytes) || 0 }));
  if (tab === "disk") {
    const { readDisk } = await import("@/lib/social/disk");
    return (await readDisk(userId)).files.slice(0, 200).map((file) => ({ id: file.id, title: file.name, note: "Диск", mime: file.mime, bytes: file.bytes, url: file.url }));
  }
  return mobileError(400, "Раздел не найден");
}

async function likePost(userId: string, id: string, liked: boolean) {
  const sql = await getSql();
  const found = await sql`select 1 from posts where id = ${id} and hidden_at is null limit 1`;
  if (!found.length) mobileError(404, "Запись не найдена");
  if (liked) await sql`insert into post_likes (post_id, user_id) values (${id}, ${userId}) on conflict do nothing`;
  else await sql`delete from post_likes where post_id = ${id} and user_id = ${userId}`;
  const [count] = await sql<{ likes: number }>`select count(*) as likes from post_likes where post_id = ${id}`;
  return { liked, likes: Number(count?.likes) || 0 };
}

export async function wallAct(userId: string, body: Record<string, unknown>) {
  if (body.action === "person") {
    const { publicPersonOf } = await import("@/lib/social/person-card");
    return { person: await publicPersonOf(userId, deskId(body.personId)) };
  }
  // The editor of the app shows a post exactly as it will be: the same rules clean it here.
  if (body.action === "post-preview") {
    const { preparePostSource } = await import("@/lib/social/post-rich");
    const { text, error } = preparePostSource(typeof body.text === "string" ? body.text : "");
    if (error) mobileError(400, error);
    const nodes = text ? postTree(text) : null;
    return nodes ? { nodes } : { text };
  }
  if (body.action === "post-later") return (await import("@/lib/social/later.server")).laterPostChange(userId, { id: body.postId, do: body.do, dueAt: body.dueAt });
  const id = deskId(body.postId);
  switch (body.action) {
    case "post-like": return likePost(userId, id, body.on === true);
    case "post-delete": return deletePostOf(userId, id);
    case "post-share": return { path: `/p/${(await sharePostOf(userId, id)).token}` };
    case "post-report": {
      const { reportContent } = await import("@/lib/social/support");
      return reportContent(userId, { targetType: "post", targetId: id, reason: reasonOf(body.reason), comment: typeof body.comment === "string" ? body.comment.trim().slice(0, 500) : "" });
    }
    default: return mobileError(400, "Действие не найдено");
  }
}

/** A post or a reply: the same form as on the site (`body`, `parentId`, `file`…), the same limits and the same review before it appears. */
export async function wallPublish(request: Request): Promise<Response> {
  if (!mobileMutationAllowed(request)) return mobileErrorReply(request, 403, "Запрос не с доверенного адреса приложения");
  if (!(Number(request.headers.get("content-length")) <= PUBLISH_MAX)) return mobileErrorReply(request, 413, "Вложения вместе больше 20 МБ");
  const userId = await reader(request);
  if (userId instanceof Response) return userId;
  const { handlePostPublish } = await import("@/lib/social/post-media.server");
  let answer: Response;
  try { answer = await handlePostPublish(request, userId); } catch { return mobileErrorReply(request, 503, "Запись не отправилась. Попробуйте ещё раз"); }
  const data = (await answer.json().catch(() => ({}))) as { message?: string; code?: string };
  return answer.ok ? mobileJson(request, data) : mobileErrorReply(request, answer.status, data.message ?? "Не удалось опубликовать");
}
