import { getSql } from "@/lib/db";
import { readWalletBalance } from "@/lib/pay/topup.server";

export async function readWidgetSnapshot(userId: string) {
  const sql = await getSql();
  const cities = await sql<{ city: string; added_at: string }>`
    select city, added_at::text from weather_cities where user_id = ${userId} order by added_at desc limit 8
  `;
  return { balance: await readWalletBalance(userId), cities };
}
