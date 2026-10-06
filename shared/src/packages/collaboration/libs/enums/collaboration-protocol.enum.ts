// The synchronization protocols the websocket endpoint speaks, by the name
// in its path. Only Yjs in main; an OT branch would add its own (ADR-0010,
// decision 2).
const CollaborationProtocol = {
  YJS: "yjs",
} as const;

export { CollaborationProtocol };
