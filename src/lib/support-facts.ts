/** The name and the version of a browser out of its long line. */
export function browserOf(agent: string): string {
  const android = /Android ([\d.]+)/.exec(agent)?.[1];
  const ios = /(?:iPhone|iPad).*? OS ([\d_]+)/.exec(agent)?.[1]?.replaceAll("_", ".");
  const system = android ? `Android ${android}` : ios ? `iOS ${ios}` : /Windows/.test(agent) ? "Windows" : /Mac OS X/.test(agent) ? "macOS" : /Linux/.test(agent) ? "Linux" : "";
  for (const [name, mark] of [["Yandex", "YaBrowser"], ["Edge", "Edg(?:A|iOS)?"], ["Opera", "OPR"], ["Samsung Internet", "SamsungBrowser"], ["Firefox", "(?:Firefox|FxiOS)"], ["Chrome", "(?:Chrome|CriOS)"], ["Safari", "Version"]] as const) {
    const version = new RegExp(`${mark}/(\\d+)`).exec(agent)?.[1];
    if (version) return [`${name} ${version}`, system].filter(Boolean).join(", ");
  }
  return system || "—";
}

/** The question with the data under it, within the limit of one message. The words of the person are never cut for the data. */
export function withFacts(text: string, facts: string, most = 4_000): string {
  const room = most - text.length - 4;
  return !facts || room < 40 ? text : `${text}\n\n—\n${facts.slice(0, room)}`;
}
