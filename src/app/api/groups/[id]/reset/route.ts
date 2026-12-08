import { resetDraw } from "@/server/service";
import { adminKey, getDeps, respond, type Ctx } from "@/server/runtime";

export const POST = (req: Request, { params }: Ctx<"id">) =>
  respond(async () => resetDraw(getDeps(), (await params).id, adminKey(req)));
