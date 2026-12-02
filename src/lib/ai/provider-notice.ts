export const busyModelNotice = {
  ru: "Модель сейчас сильно загружена. Выберите другую модель или попробуйте позже.",
  en: "This model is busy. Choose another model or try again later.",
  kk: "Модельге жүктеме көп. Басқа модельді таңдаңыз немесе кейінірек қайталап көріңіз.",
};

export function isProviderNotice(message: string) {
  return Object.values(busyModelNotice).includes(message) ||
    /ни один из провайдеров не ответил|провайдер (?:не ответил|временно недоступен)|(?:^|\n)\d{3}\s+\S+\.\S+\s+(?:http|auth|timeout|empty)\b/i.test(message);
}
