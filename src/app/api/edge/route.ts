import { getEdgeView } from "@/server/service";
import { getDeps, readJson, respond } from "@/server/runtime";

// POST with the edge ID in the body, so the capability never lands in URL access logs.
export const POST = (req: Request) =>
  respond(async () => getEdgeView(getDeps(), String((await readJson(req)).edgeId)));
