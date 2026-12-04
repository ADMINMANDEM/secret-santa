import { draw } from "@/server/service";
import { adminKey, getDeps, readJson, respond, type Ctx } from "@/server/runtime";

// The body may carry the organiser's email login. It is used for this request only and never logged or stored.
export const POST = (req: Request, { params }: Ctx<"id">) =>
  respond(async () => draw(getDeps(), (await params).id, adminKey(req), (await readJson(req)).sender));
