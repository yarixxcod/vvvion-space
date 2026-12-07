export const NETWORK_NOTICE = "vvvion:network-notice";

const NETWORK_MESSAGE = /failed to fetch|network\s?error|network request failed|load failed|failed to load|fetch failed|error loading dynamically imported module|importing a module script failed|chunkloaderror/i;

export function isNetworkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return NETWORK_MESSAGE.test(message);
}

export function loadError(message: string, fallback = "Не удалось загрузить. Проверьте соединение.") {
  return !message.trim() || isNetworkError(message) ? fallback : message.trim();
}
