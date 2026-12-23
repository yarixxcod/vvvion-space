import type { PushProblem } from "@/lib/browser-push";

const TEXT = {
  denied: {
    ru: "Chrome не дал разрешение. Нажмите на значок слева от адреса сайта → «Разрешения» → «Уведомления» → «Разрешить».",
    en: "Chrome did not allow it. Tap the icon left of the site address → Permissions → Notifications → Allow.",
    kk: "Chrome рұқсат бермеді. Сайт мекенжайының сол жағындағы белгішені басып, «Рұқсаттар» → «Хабарламалар» → «Рұқсат беру» тармағын таңдаңыз.",
  },
  service: {
    ru: "Chrome не смог связаться со службой уведомлений Google. Проверьте интернет или VPN и попробуйте ещё раз.",
    en: "Chrome couldn’t reach Google’s notification service. Check your connection or VPN and try again.",
    kk: "Chrome Google хабарлама қызметіне қосыла алмады. Интернетті немесе VPN тексеріп, қайталап көріңіз.",
  },
  server: {
    ru: "Сайт не сохранил подключение. Обновите страницу и попробуйте ещё раз.",
    en: "The site couldn’t save the connection. Refresh the page and try again.",
    kk: "Сайт қосылымды сақтамады. Бетті жаңартып, қайталап көріңіз.",
  },
} satisfies Record<PushProblem, { ru: string; en: string; kk: string }>;

export const pushProblemText = (problem: PushProblem) => TEXT[problem];
