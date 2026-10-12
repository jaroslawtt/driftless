import { z } from "zod";
import { UserValidationRule } from "../../../users/users";
import { PRESENCE_COLORS } from "../constants/presence-colors.constant";

// Who a presence state in a document's room belongs to (ADR-0010, decision
// 14): the user's id, full name and presence colour key. The room writes it
// into every state a connection sends, so a client cannot pose as someone
// else; the browser still checks it, as any data from the network.
const collaborationUserValidationSchema = z.object({
  id: z.string().min(1),
  // The room cuts a longer name (from before sign-up had a limit).
  name: z.string().max(UserValidationRule.FULL_NAME_MAX_LENGTH),
  color: z.enum(PRESENCE_COLORS),
});

export { collaborationUserValidationSchema };
