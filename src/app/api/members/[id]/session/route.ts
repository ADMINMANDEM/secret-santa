import { getSession } from "@/server/service";
import { getDeps, readJson, respond, type Ctx } from "@/server/runtime";

export const POST = (req: Request, { params }: Ctx<"id">) =>
  respond(async () => getSession(getDeps(), (await params).id, (await readJson(req)).authKey));
