import { getAdminView } from "@/server/service";
import { adminKey, getDeps, respond, type Ctx } from "@/server/runtime";

export const GET = (req: Request, { params }: Ctx<"id">) =>
  respond(async () => getAdminView(getDeps(), (await params).id, adminKey(req)));
