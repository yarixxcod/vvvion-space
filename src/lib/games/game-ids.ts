/** Every game of the hall by the name the site, the app and the table of hidden games know it by. */
export const GAME_IDS = ["novella", "career", "stall", "snake", "tiles", "mine", "garden", "blocks", "slide", "memory", "lights", "trivia"] as const;
export type GameId = (typeof GAME_IDS)[number];
