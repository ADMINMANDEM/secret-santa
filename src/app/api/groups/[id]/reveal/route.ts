import { getReveal } from "@/server/service";
import { getDeps, respond, type Ctx } from "@/server/runtime";

export const GET = (_: Request, { params }: Ctx<"id">) => respond(async () => getReveal(getDeps(), (await params).id));
