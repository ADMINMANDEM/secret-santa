import { getGroupByJoinCode, joinGroup } from "@/server/service";
import { getDeps, readJson, respond, type Ctx } from "@/server/runtime";

export const GET = (_: Request, { params }: Ctx<"code">) =>
  respond(async () => getGroupByJoinCode(getDeps(), (await params).code));

export const POST = (req: Request, { params }: Ctx<"code">) =>
  respond(async () => joinGroup(getDeps(), (await params).code, await readJson(req)));
