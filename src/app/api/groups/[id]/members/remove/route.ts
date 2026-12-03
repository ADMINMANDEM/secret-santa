import { removeMember } from "@/server/service";
import { adminKey, getDeps, readJson, respond, type Ctx } from "@/server/runtime";

export const POST = (req: Request, { params }: Ctx<"id">) =>
  respond(async () => removeMember(getDeps(), (await params).id, adminKey(req), (await readJson(req)).memberId));
