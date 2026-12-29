import { getSql } from "@/lib/db";

export async function usageFor(userId: string) {
  const sql = await getSql();
  const rows = await sql<{ requests: number; tokens: number; images: number }>`
    select count(*)::int as requests,
           coalesce(sum(prompt_tokens + completion_tokens), 0)::int as tokens,
           coalesce(sum(images), 0)::int as images
    from api_usage
    where user_id = ${userId} and created_at > now() - interval '24 hours'
  `;
  return {
    requests: Number(rows[0]?.requests ?? 0),
    tokens: Number(rows[0]?.tokens ?? 0),
    images: Number(rows[0]?.images ?? 0),
  };
}
