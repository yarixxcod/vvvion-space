import { spoken } from "./circle.server";
import { mobileError, type MobileActor } from "./http.server";

const ID = /^[0-9a-f-]{36}$/;
const idOf = (value: unknown) => (typeof value === "string" && ID.test(value) ? value : mobileError(404, "Видео не найдено"));

/** Video Studio for the app: the models with all they can do, the clips, the techniques of the director and ready ideas. */
export async function studioRead(actor: MobileActor, query: URLSearchParams) {
  return spoken(async () => {
    const studio = await import("@/lib/social/studio.server");
    const one = query.get("job");
    if (one !== null) return { job: await studio.readVideoJob(actor.id, one) ?? mobileError(404, "Видео не найдено") };
    const [{ isPremium }, access, presets, core] = await Promise.all([import("@/lib/social/premium"), import("@/lib/social/access").then((mod) => mod.assertActive(actor.id)), import("@/lib/social/studio-presets"), import("@/lib/social/studio-core")]);
    const [models, jobs, premium] = await Promise.all([studio.listVideoModels(), studio.listVideoJobs(actor.id), isPremium(actor.id)]);
    return {
      models, jobs, premium, admin: access.role === "admin", limits: { active: core.VIDEO_ACTIVE_LIMIT, prompt: core.VIDEO_PROMPT_MAX, board: core.BOARD_MAX },
      ...(query.get("words") === "1" ? { groups: presets.PRESET_GROUPS, presets: presets.PRESETS.map(({ id, group, name }) => ({ id, group, name })), templates: presets.TEMPLATES } : {}),
    };
  });
}

export async function studioAct(actor: MobileActor, body: Record<string, unknown>) {
  return spoken(async () => {
    const studio = await import("@/lib/social/studio.server");
    switch (body.action) {
      case "create": {
        const { videoInput } = await import("@/lib/social/studio-core");
        // "after": any model goes on from the last frame of a clip; the server takes that frame itself.
        const image = typeof body.after === "string" && body.after ? await studio.videoLastFrame(actor.id, idOf(body.after)) : body.image;
        return studio.createVideoJob(actor.id, videoInput({ ...body, image }), "app");
      }
      case "board": { const { boardInput } = await import("@/lib/social/studio"); const input = boardInput(body); return studio.createBoard(actor.id, input.base, input.scenes, input.linked, "app"); }
      case "join": return studio.joinVideos(actor.id, Array.isArray(body.ids) ? body.ids.slice(0, 12).map(idOf) : []);
      case "improve": { const text = typeof body.text === "string" ? body.text.trim() : ""; if (text.length < 3) mobileError(400, "Сначала напишите идею"); return { text: await studio.improvePrompt(actor.id, text) }; }
      case "scenes": { const text = typeof body.text === "string" ? body.text.trim() : ""; if (text.length < 10) mobileError(400, "Расскажите историю хотя бы одним предложением"); return { scenes: await studio.splitIdea(actor.id, text.slice(0, 2_000)) }; }
      case "star": await studio.starVideo(actor.id, idOf(body.id), body.on === true); return { ok: true };
      case "remove": await studio.deleteVideoJob(actor.id, idOf(body.id)); return { ok: true };
      default: return mobileError(400, "Действие не найдено");
    }
  });
}
