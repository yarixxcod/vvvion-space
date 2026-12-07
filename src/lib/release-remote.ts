import { createServerFn } from "@tanstack/react-start";

export const fetchReleaseCommits = createServerFn({ method: "GET" }).handler(async () => {
  const { readReleaseCommits } = await import("./release-commits.server");
  return readReleaseCommits();
});
