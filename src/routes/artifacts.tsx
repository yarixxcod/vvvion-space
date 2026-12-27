import { createFileRoute, redirect } from "@tanstack/react-router";

/** The earlier address of Projects: old links, notifications and versions of the app still use it. */
export const Route = createFileRoute("/artifacts")({
  beforeLoad: ({ search }) => { throw redirect({ to: "/projects", search: search as never }); },
});
