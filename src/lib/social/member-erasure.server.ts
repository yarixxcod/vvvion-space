import { createHash } from "node:crypto";
import { dbSource, withTransaction, type Sql } from "@/lib/db";
import { queueCircleAccountBlobs, retryCircleBlobGc } from "./circle-blob-gc.server";

const ownedTables = [
  "account_away", "account_limits", "account_seen", "ai_settings", "app_devices", "app_notices", "calendar_reminder_queue", "chat_attempts", "checkin_links",
  "disk_accounts", "disk_shares", "memory_objects", "music_artist_likes", "music_lists", "music_tracks", "pet_food", "pet_rewards", "pets", "post_files", "post_likes",
  "push_dialog_gate", "push_log", "push_settings", "push_tokens", "room_message_likes", "scheduled_messages", "scheduled_posts", "handle_changes",
  "saved_chat_gone", "saved_chats", "session_epoch", "shared_chats", "support_notices", "telegram_codes",
  "telegram_sessions", "user_interests", "user_presence", "circle_presence", "sticker_installs", "sticker_packs", "podcast_subs", "vpn_counters", "vpn_pulls",
  "vpn_sync", "vpn_app_counters", "vpn_app_days", "promo_uses", "vpn_trials", "vpn_usage_days", "wallets", "weather_cities",
] as const;

export async function purgeMemberRows(sql: Sql, id: string, email: string) {
  await sql`delete from login_guard where key = ${createHash("sha256").update(`login:${email.toLowerCase()}`).digest("hex")}`;
  await sql`delete from "verification" where identifier = ${id} or lower(identifier) = lower(${email})`;
  await sql`delete from mail_codes where user_id = ${id} or lower(email) = lower(${email}) or lower(new_email) = lower(${email})`;
  await sql`delete from direct_messages where from_user_id = ${id} or to_user_id = ${id}`;
  await sql`delete from friend_links where from_id = ${id} or to_id = ${id}`;
  await sql`update posts set parent_id = null where user_id <> ${id} and parent_id in (select id from posts where user_id = ${id})`;
  await sql`delete from posts where user_id = ${id}`;

  await queueCircleAccountBlobs(sql, id);
  // Bookshelf uploads do not use Circle's filesystem fallback. Circle stays
  // queued until after commit, because another retained file may share a blob.
  await sql`delete from file_chunks where id in (select id from file_uploads where user_id = ${id} and room_id = 'shelf')`;
  await sql`delete from file_uploads where user_id = ${id} and room_id = 'shelf'`;
  await sql`delete from room_files where user_id = ${id}`;
  await sql`delete from room_messages where user_id = ${id}`;
  await sql`
    delete from rooms r where kind = 'dm'
      and exists (select 1 from room_members where room_id = r.id and user_id = ${id})
      and not exists (select 1 from room_messages where room_id = r.id)
  `;
  await sql`delete from room_members where user_id = ${id}`;
  await sql`
    update rooms r set created_by = coalesce(
      (select m.user_id from room_members m where m.room_id = r.id order by m.joined_at, m.user_id limit 1),
      ''
    ), dm_key = case when kind = 'dm' then null else dm_key end
    where created_by = ${id} or split_part(dm_key, '|', 1) = ${id} or split_part(dm_key, '|', 2) = ${id}
  `;
  await sql`delete from rooms where created_by = '' and not exists (select 1 from room_members where room_id = rooms.id)`;

  await sql`
    delete from support_attachments where owner_id = ${id}
      or ticket_id in (select id from support_tickets where user_id = ${id})
      or message_id in (select id from support_messages where author_id = ${id})
  `;
  await sql`delete from support_messages where author_id = ${id} or ticket_id in (select id from support_tickets where user_id = ${id})`;
  await sql`delete from support_tickets where user_id = ${id}`;
  await sql`update support_tickets set assignee_id = null where assignee_id = ${id}`;
  await sql`delete from content_reports where reporter_id = ${id} or author_id = ${id} or (target_type = 'user' and target_id = ${id})`;
  await sql`update content_reports set assignee_id = null where assignee_id = ${id}`;
  await sql`delete from moderation_appeals where user_id = ${id} or action_id in (select id from moderation_actions where target_user_id = ${id})`;
  await sql`delete from moderation_actions where target_user_id = ${id}`;
  await sql`update moderation_actions set actor_id = '' where actor_id = ${id}`;
  await sql`update support_events set actor_id = null where actor_id = ${id}`;
  await sql`delete from telegram_updates where chat_id in (select chat_id from telegram_links where user_id = ${id})`;
  await sql`delete from telegram_links where user_id = ${id}`;
  await sql`delete from referral_joins where inviter_id = ${id} or invitee_id = ${id}`;
  await sql`delete from wallet_transfers where (from_id = ${id} and to_id is null) or (to_id = ${id} and from_id is null)`;
  await sql`update wallet_transfers set note = '' where from_id = ${id} or to_id = ${id}`;
  await sql`delete from vpn_audit where user_id = ${id}`;
  await sql`update vpn_audit set actor_id = null where actor_id = ${id}`;
  await sql`update backup_jobs set created_by = '' where created_by = ${id}`;
  for (const table of ownedTables) await sql.query(`delete from ${table} where user_id = $1`, [id]);
  await sql`delete from "user" where id = ${id}`;
}

/** An administrator, the official account: nobody deletes them from here. */
export async function protectedMember(sql: Sql, id: string): Promise<boolean> {
  const [row] = await sql<{ kept: boolean }>`
    select (exists (select 1 from "user" where id = ${id} and lower(trim(name)) = 'vvvion agent')
      or exists (select 1 from members where user_id = ${id} and role = 'admin')
      or exists (select 1 from circle_agent where user_id = ${id})) as kept
  `;
  return Boolean(row?.kept);
}
/** Real money is not settled yet: the records have to stay. */
async function owedMember(sql: Sql, id: string): Promise<boolean> {
  const [row] = await sql<{ owed: boolean }>`
    select (exists (select 1 from vubli_topups where user_id = ${id} and status in ('pending', 'paid', 'manual_review'))
      or exists (select 1 from bank_loans where user_id = ${id} and closed_at is null)
      or exists (select 1 from wallets where user_id = ${id} and (purchased <> 0 or held <> 0))) as owed
  `;
  return Boolean(row?.owed);
}
async function eraseWhole(sql: Sql, id: string, email: string) {
  const [has] = await sql<{ memory: boolean; mega: boolean }>`
    select exists (select 1 from memory_objects where user_id = ${id}) as memory,
      exists (select 1 from mega_entries where user_id = ${id} and kind = 'file') as mega
  `;
  if (has.mega) {
    const { eraseMegaFilesForMember } = await import("./mega");
    await eraseMegaFilesForMember(sql, id);
  }
  if (dbSource === "neon") await sql`select pg_advisory_xact_lock(('x' || substr(md5(${id}), 1, 16))::bit(64)::bigint)`;
  const { eraseMemoryObject } = await import("@/lib/ai/memory-store.server");
  await eraseMemoryObject(id, has.memory);
  await purgeMemberRows(sql, id, email);
}

export async function eraseMember(adminId: string, id: string, confirmation: string) {
  if (id === adminId) throw new Error("Свой аккаунт удаляется в настройках профиля.");
  const result = await withTransaction(async (sql) => {
    const [user] = await sql<{ email: string }>`select email from "user" where id = ${id} for update`;
    if (!user) throw new Error("Аккаунт уже удалён или не найден.");
    if (confirmation.trim().toLowerCase() !== user.email.toLowerCase()) throw new Error("Введите почту удаляемого аккаунта.");
    if (await protectedMember(sql, id)) throw new Error("Администратора или служебный аккаунт нельзя удалить здесь.");
    if (await owedMember(sql, id)) throw new Error("Нужна проверка расчётов и хранения финансовых записей. Удаление остановлено.");
    await eraseWhole(sql, id, user.email);
  });
  retryCircleBlobGc();
  return result;
}

/** The person asked for it long ago and has not come since. False: the account stays. */
export async function eraseAway(id: string, due: (sql: Sql) => Promise<boolean>): Promise<boolean> {
  const gone = await withTransaction(async (sql) => {
    const [user] = await sql<{ email: string }>`select email from "user" where id = ${id} for update`;
    // Asked again under the lock: they may have come a moment ago.
    if (!user || !await due(sql) || await protectedMember(sql, id) || await owedMember(sql, id)) return false;
    await eraseWhole(sql, id, user.email);
    return true;
  });
  if (gone) retryCircleBlobGc();
  return gone;
}
