// Turns the script of the visual novel into the file that the site and the app play. Run after every change of the text.
import { readFileSync, writeFileSync } from "node:fs";
import { compile } from "../src/lib/novella/novella.ts";
const story = compile(readFileSync("src/lib/novella/story-1.txt", "utf8"));
writeFileSync("src/lib/novella/story-1.json", JSON.stringify(story) + "\n");
console.log(story.steps.length, "steps");
