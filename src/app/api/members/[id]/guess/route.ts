import { submitGuess } from "@/server/service";
import { getDeps, readJson, respond, type Ctx } from "@/server/runtime";

export const POST = (req: Request, { params }: Ctx<"id">) =>
  respond(async () => {
    const b = await readJson(req);
    return submitGuess(getDeps(), (await params).id, b.authKey, b.guessedSantaId);
  });
