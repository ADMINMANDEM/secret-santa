import { updateMemberEmail } from "@/server/service";
import { adminKey, getDeps, readJson, respond, type Ctx } from "@/server/runtime";

export const POST = (req: Request, { params }: Ctx<"id">) =>
  respond(async () => {
    const b = await readJson(req);
    return updateMemberEmail(getDeps(), (await params).id, adminKey(req), b.memberId, b.email);
  });
