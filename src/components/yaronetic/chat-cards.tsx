import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { openPersonCard } from "@/components/yaronetic/person-card";
import { PersonFace } from "@/components/yaronetic/person-face";
import { VubleIcon } from "@/components/yaronetic/vuble-coin";
import { useTx } from "@/lib/lang";
import { geoPoint } from "@/lib/screen/mark";
import { readChatCard, type ChatCard } from "@/lib/social/chat-cards";
import "./chat-cards.css";

const known = new Map<string, Promise<ChatCard | null>>();
function useCard(kind: "pay" | "person", id: string) {
  const [card, setCard] = useState<ChatCard | null | undefined>(undefined);
  useEffect(() => {
    let gone = false;
    const asked = known.get(id) ?? readChatCard({ data: { kind, id } });
    known.set(id, asked);
    asked.then((row) => { if (!gone) setCard(row); }, () => { known.delete(id); if (!gone) setCard(null); });
    return () => { gone = true; };
  }, [id, kind]);
  return card;
}

export function PayCard({ id, author, mine }: { id: string; /** Who wrote the message: only their own transfer is shown. */ author: string; mine: boolean }) {
  const tx = useTx();
  const card = useCard("pay", id);
  if (card === undefined) return <div className="cc-card cc-wait" />;
  if (card?.kind !== "pay" || card.from !== author) return null;
  return <div className="cc-card cc-pay"><span className="cc-coin"><VubleIcon /></span><span><strong>{card.amount.toLocaleString("ru-RU")}</strong>
    <small>{mine ? tx({ ru: "Вы перевели вубли", en: "You sent vubles", kk: "Сіз вубли аудардыңыз" }) : tx({ ru: "Вам перевели вубли", en: "Vubles for you", kk: "Сізге вубли аударылды" })}</small>
    {card.note ? <em>{card.note}</em> : null}</span></div>;
}

export function ContactCard({ id }: { id: string }) {
  const tx = useTx();
  const card = useCard("person", id);
  if (card === undefined) return <div className="cc-card cc-wait" />;
  if (card?.kind !== "person") return <p className="mt-1 text-xs opacity-70">{tx({ ru: "Контакт удалён", en: "The contact is gone", kk: "Контакт жойылған" })}</p>;
  return <button type="button" className="press cc-card" onClick={() => openPersonCard(card.id)}><PersonFace name={card.name} image={card.image} size={44} />
    <span><strong>{card.name}</strong><small>{card.handle || tx({ ru: "Открыть профиль", en: "Open the profile", kk: "Профильді ашу" })}</small></span></button>;
}

const ZOOM = 15, TILE = 256;
/** A still map of nine tiles around the point; a tap opens a real one. */
export function PlaceMap({ point }: { point: string }) {
  const tx = useTx();
  const at = geoPoint(point);
  if (!at) return null;
  const n = 2 ** ZOOM, rad = (at.lat * Math.PI) / 180;
  const x = ((at.lon + 180) / 360) * n, y = ((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n;
  const tiles = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ x: Math.floor(x) + dx, y: Math.floor(y) + dy })));
  return <a className="press cc-map" href={`https://yandex.ru/maps/?pt=${at.lon},${at.lat}&z=16&l=map`} target="_blank" rel="noreferrer noopener" aria-label={tx({ ru: "Геопозиция. Открыть карту", en: "Location. Open the map", kk: "Орналасқан жер. Картаны ашу" })}>
    <span className="cc-tiles" aria-hidden>{tiles.map((tile) => <img key={`${tile.x}-${tile.y}`} alt="" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.style.visibility = "hidden"; }} src={`https://tile.openstreetmap.org/${ZOOM}/${((tile.x % n) + n) % n}/${tile.y}.png`}
      style={{ left: `calc(50% + ${(tile.x - x) * TILE}px)`, top: `calc(50% + ${(tile.y - y) * TILE}px)` }} />)}</span>
    <MapPin aria-hidden /><small>© OpenStreetMap</small></a>;
}
