import { createGroup } from "@/server/service";
import { getDeps, readJson, respond } from "@/server/runtime";

export const POST = (req: Request) =>
  respond(async () => createGroup(getDeps(), await readJson(req) as Parameters<typeof createGroup>[1]));
