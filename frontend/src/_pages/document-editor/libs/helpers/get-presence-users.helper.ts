import {
  type CollaborationUser,
  collaborationUserValidationSchema,
} from "@shared/index";

// Who is in the document's room, for the top bar's avatars (ADR-0010,
// decision 14): the signed-in user first, then everyone else in the order
// they came, each person once — two tabs of one person, or this user's own
// other tab, are one avatar. `states` is the page's presence (awareness
// states); a state without a `user` the room vouched for is not counted.
const getPresenceUsers = (
  states: ReadonlyMap<number, Record<string, unknown>>,
  self: CollaborationUser,
): CollaborationUser[] => {
  const users = new Map<string, CollaborationUser>([[self.id, self]]);

  for (const state of states.values()) {
    const user = collaborationUserValidationSchema.safeParse(state["user"]);

    if (user.success && !users.has(user.data.id)) {
      users.set(user.data.id, user.data);
    }
  }

  return [...users.values()];
};

export { getPresenceUsers };
