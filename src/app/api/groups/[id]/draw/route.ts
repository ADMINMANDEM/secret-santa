import { draw } from "@/server/service";
import { adminKey, getDeps, respond, type Ctx } from "@/server/runtime";

export const POST = (req: Request, { params }: Ctx<"id">) =>
  respond(async () => draw(getDeps(), (await params).id, adminKey(req)));
