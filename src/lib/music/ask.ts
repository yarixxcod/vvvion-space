import { artistKey } from "./wiki.ts";

/** What the person asks the assistant to play. "sure": the words can only be about music, otherwise something has to be found by this very name. */
export type MusicAsk = { kind: "wave" | "liked" } | { kind: "wish"; text: string; sure: boolean };

const START = /^(?:(?:привет|эй|пожалуйста|плиз|а|ну|и|слушай|давай|можешь|можете|сможешь|мне|ввион|вивион|vvvion|hey|please|can\s+you|could\s+you|өтінемін)[\s,!]+)*(?:включ(?:и|ите|ай|ить)|врубай|вруби(?:те)?|постав(?:ь|ьте|ить)|запусти(?:те|ть)?|сыграй(?:те)?|проиграй(?:те)?|заведи|play|put\s+on|turn\s+on|қос(?:шы|ыңыз)?|ойнат(?:шы|ыңыз)?)(?=$|[\s,:«"“])[\s,:]*(?:(?:мне|нам|ка|пожалуйста|плиз|please|me|some|a|the|for\s+me)[\s,]+)*/iu;
const WORD = /(?:^|[^\p{L}])(?:музык\p{L}*|музон\p{L}*|песн\p{L}*|песенк\p{L}*|трек\p{L}*|плейлист\p{L}*|альбом\p{L}*|хит\p{L}*|саундтрек\p{L}*|мелоди\p{L}*|диджея|music|songs?|tracks?|playlist|album|ән\p{L}*|музыка\p{L}*)(?=$|[^\p{L}])/iu;
/** Words that only say that something is to sound. */
const EMPTY = /(?:^|(?<=[^\p{L}]))(?:музык[ауи]|музон|музычк[ауи]|песн[юияе]|песенк[ауи]|трек[и]?|какую-?\s*нибудь|какой-?\s*нибудь|какие-?\s*нибудь|любую|любой|music|a?\s*song|a?\s*track|some)(?=$|[^\p{L}])/giu;
export const VAGUE = /(?:^|[^\p{L}])(?:что[-\s]?(?:то|нибудь)|ч[её][-\s]?(?:то|нибудь)|чего[-\s]?нибудь|something|бірдеңе|бірнәрсе)(?=$|[^\p{L}])/iu;
const MOOD = /(?:^|[^\p{L}])(?:грустн\p{L}*|печальн\p{L}*|весел\p{L}*|вес[её]л\p{L}*|спокойн\p{L}*|бодр\p{L}*|энергичн\p{L}*|романтич\p{L}*|мрачн\p{L}*|тяж[её]л\p{L}*|л[её]гк\p{L}*|медленн\p{L}*|быстр\p{L}*|танцевальн\p{L}*|душевн\p{L}*|рок|джаз|поп|рэп|реп|хип-?хоп|метал\p{L}*|классик\p{L}*|шансон|фонк|техно|хаус|лоу-?фай|lo-?fi|lofi|phonk|rock|jazz|pop|rap|techno|house|sad|happy|calm|chill|energetic|мұңды|көңілді|тыныш)(?=$|[^\p{L}])/iu;
const FOR = /(?:^|[^\p{L}])(?:для|под|на\s+(?:вечер|утро|ночь)|в\s+дорогу|for)\s+\p{L}/iu;
/** Other things that are switched on. */
const OTHER = /(?:^|[^\p{L}])(?:будильник\p{L}*|таймер\p{L}*|напомина\p{L}*|агент\p{L}*|свет|ламп\p{L}*|режим\p{L}*|тем[ауы]|поиск\p{L}*|интернет\p{L}*|камер\p{L}*|микрофон\p{L}*|уведомлени\p{L}*|vpn|впн|wi-?fi|вай-?фай|блютуз\p{L}*|bluetooth|фонарик|видео\p{L}*|фильм\p{L}*|сериал\p{L}*|мульт\p{L}*|подкаст\p{L}*|радио|игр\p{L}*|код\p{L}*|функци\p{L}*|настройк\p{L}*|перевод\p{L}*|голос\p{L}*|звук\p{L}*|экран\p{L}*|в\s+(?:список|текст|таблиц\p{L}*|резюме|план|ответ|письмо|отч[её]т)|задач\p{L}*|оценк\p{L}*|диагноз|лайк|точку|запятую|podcast|alarm|timer|light|video|mode|dark|search|game|server|сервер\p{L}*|скрипт\p{L}*|программ\p{L}*|приложени\p{L}*|компьютер\p{L}*|ноутбук\p{L}*|телевизор\p{L}*|чайник)(?=$|[^\p{L}])/iu;

/** Short orders only: "включи что-то грустное", "поставь Кино — Группа крови", "play some jazz". */
export function musicAsk(raw: string): MusicAsk | null {
  const text = raw.replace(/\s+/g, " ").trim().replace(/[.!…]+$/, "");
  if (text.length < 4 || text.length > 160 || raw.trim().includes("\n") || /```|https?:/.test(text)) return null;
  const start = START.exec(text);
  if (!start) return null;
  const rest = text.slice(start[0].length).replace(/\?+$/, "").trim();
  if (!rest || OTHER.test(rest)) return null;
  if (/^(?:мою\s+|менің\s+|my\s+)?(?:волну|толқын\p{L}*|wave)(?:\s+музыки)?$/iu.test(rest)) return { kind: "wave" };
  if (/^(?:мо[июйё]\s+|все\s+|my\s+)*(?:любим(?:ое|ые|ую)|лайки|понравивш\p{L}+|избранн(?:ое|ые)|liked|favou?rites?|таңдаулы\p{L}*)(?:\s+(?:песни|треки|музыку|songs|tracks|music))?$/iu.test(rest)) return { kind: "liked" };
  const bare = rest.replace(EMPTY, " ").replace(/\s+/g, " ").trim().replace(/^(?:мою|мои|мой|my|менің)$/iu, "");
  if (bare.replace(/[^\p{L}\p{N}]/gu, "").length < 2) return { kind: "wave" };
  const vague = VAGUE.test(rest) || MOOD.test(rest) || FOR.test(rest);
  return { kind: "wish", text: bare.replace(/^[«"“„]+|[»"”]+$/gu, "").trim(), sure: vague || WORD.test(rest) };
}
/** A mood is for the disc jockey; a name is looked for. */
export const isMood = (text: string) => VAGUE.test(text) || MOOD.test(text) || FOR.test(text);

type Named = { title: string; artist: string };
const words = (text: string) => text.toLocaleLowerCase("ru").replace(/ё/g, "е").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const singers = (artist: string) => artist.split(/\s*(?:,|;|&|\sfeat\.?\s|\sft\.?\s)\s*/i).map(artistKey).filter(Boolean);
/** Who or what was named: a musician of exactly this name, or the song that holds every word. Null: nothing of the kind. */
export function namedBy<T extends Named>(text: string, songs: readonly T[]): { artist: string } | { song: T } | null {
  const key = artistKey(text), need = words(text);
  if (!key || !need.length) return null;
  const sung = songs.find((song) => singers(song.artist).includes(key));
  if (sung) return { artist: text };
  const exact = songs.find((song) => artistKey(song.title) === key);
  if (exact) return { song: exact };
  if (need.length < 2) return null;
  const song = songs.find((row) => { const have = new Set(words(`${row.artist} ${row.title}`)); return need.every((word) => have.has(word)); });
  return song ? { song } : null;
}
