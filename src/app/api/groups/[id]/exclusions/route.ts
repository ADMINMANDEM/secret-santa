import { addExclusion, removeExclusion } from "@/server/service";
import { adminKey, getDeps, readJson, respond, type Ctx } from "@/server/runtime";

export const POST = (req: Request, { params }: Ctx<"id">) =>
  respond(async () => {
    const b = await readJson(req);
    return addExclusion(getDeps(), (await params).id, adminKey(req), b.a, b.b);
  });

export const DELETE = (req: Request, { params }: Ctx<"id">) =>
  respond(async () => {
    const b = await readJson(req);
    return removeExclusion(getDeps(), (await params).id, adminKey(req), b.a, b.b);
  });
