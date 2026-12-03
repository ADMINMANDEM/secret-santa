import { getEdgeView } from "@/server/service";
import { getDeps, readJson, respond } from "@/server/runtime";
import { ideasEnabled } from "@/server/ideas";

// POST with the edge ID in the body, so the capability never lands in URL access logs.
export const POST = (req: Request) =>
  respond(async () => ({
    ...(await getEdgeView(getDeps(), String((await readJson(req)).edgeId))),
    ideasEnabled: ideasEnabled(),
  }));
