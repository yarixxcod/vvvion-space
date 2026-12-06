export const circleReactions = ["thumbs", "laugh", "sparkles", "wow"] as const;
export type CircleReaction = (typeof circleReactions)[number];
export type CircleReactionCount = { reaction: CircleReaction; count: number; mine: boolean };

export function parseCircleReaction(value: unknown): CircleReaction {
  if (typeof value !== "string" || !circleReactions.some((item) => item === value)) {
    throw new Error("Реакция не найдена");
  }
  return value as CircleReaction;
}
