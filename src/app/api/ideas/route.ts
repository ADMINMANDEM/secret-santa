import { generateIdeas, ideasEnabled } from "@/server/ideas";
import { getDeps, readJson, respond } from "@/server/runtime";
import { getEdgeView, ServiceError } from "@/server/service";

// Crude per-edge limiter. In-memory, so per-instance; good enough to stop a stuck button.
const hits = new Map<string, number[]>();
function allow(key: string, max = 5, windowMs = 3_600_000) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) return false;
  hits.set(key, [...recent, now]);
  return true;
}

export const POST = (req: Request) =>
  respond(async () => {
    if (!ideasEnabled()) throw new ServiceError(503, "Gift ideas aren't set up on this server");
    const edgeId = String((await readJson(req)).edgeId);
    const view = await getEdgeView(getDeps(), edgeId);
    if (!allow(edgeId)) throw new ServiceError(429, "That's enough ideas for now. Try again later.");
    try {
      const ideas = await generateIdeas({
        likes: view.receiver.likes,
        dislikes: view.receiver.dislikes,
        budgetMinor: view.group.budgetMinor,
        currency: view.group.currency,
      });
      return { ideas, currency: view.group.currency };
    } catch {
      throw new ServiceError(502, "Couldn't get ideas right now");
    }
  });
