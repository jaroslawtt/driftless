import { isChangeOrigin } from "@tiptap/extension-collaboration";
import { type Transaction } from "@tiptap/pm/state";

// Whether a batch of transactions holds one that Collaboration's y-sync
// plugin dispatched: a change that came from the Y.Doc (another client's,
// the server's repair, the first render of the synced document) rather
// than from this editor. Every appendTransaction of ours returns null for
// such a batch (ADR-0010, decision 13): only the client that made a change
// normalizes it, before it goes into the Y.Doc, and the others receive it
// already normalized. A normalizer that ran on a received change would
// write its own copy of the fix into the Y.Doc, and two clients doing so
// at once would merge into two (two trailing paragraphs, say). An editor
// without Collaboration never has such a transaction.
const hasRemoteChange = (transactions: readonly Transaction[]): boolean => {
  return transactions.some((transaction) => isChangeOrigin(transaction));
};

export { hasRemoteChange };
