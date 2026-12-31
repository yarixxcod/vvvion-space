/** "Chrome, Windows": what a person sees on the phone before letting the computer in. Only known words get through. */
export function deviceName(agent: string): string {
  const program = /VVVionDesktop\//.test(agent) ? "VVVion" : /YaBrowser\//.test(agent) ? "Yandex Browser" : /Edg(?:A|iOS)?\//.test(agent) ? "Edge" : /OPR\/|Opera/.test(agent) ? "Opera"
    : /Firefox\/|FxiOS\//.test(agent) ? "Firefox" : /SamsungBrowser\//.test(agent) ? "Samsung Internet" : /Chrome\/|CriOS\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : "";
  const system = /iPhone|iPad|iPod/.test(agent) ? "iOS" : /Android/.test(agent) ? "Android" : /Windows/.test(agent) ? "Windows" : /Mac OS X|Macintosh/.test(agent) ? "macOS" : /CrOS/.test(agent) ? "ChromeOS" : /Linux/.test(agent) ? "Linux" : "";
  return [program, system].filter(Boolean).join(", ");
}
