import {
  applyDocumentContentRepairs,
  COLLABORATION_FRAGMENT_NAME,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
  getDocumentContentRepairs,
  yXmlFragmentToDocumentContent,
} from "@shared/index";
import { Editor, type JSONContent } from "@tiptap/react";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addTrailingParagraph } from "../helpers/helpers";
import { getDocumentExtensions } from "./get-document-extensions";

// Два редактора с Collaboration над двумя Y.Doc, связанными очередью
// обновлений в памяти, как комната на сервере (ADR-0010): jsdom не
// открывает настоящий websocket. Обновление от «сервера» применяется с
// origin REMOTE; всё, что Y.Doc получил с другим origin, — правка этого
// клиента, которую он отправил бы.

const REMOTE = Symbol("remote");

type Client = {
  doc: Y.Doc;
  editor: Editor;
  // Обновления, которые этот клиент отправил бы на сервер.
  sent: Uint8Array[];
  // Ещё не доставленные другим клиентам.
  outbox: Uint8Array[];
};

const clients: Client[] = [];

const text = (value: string): JSONContent => {
  return { type: "text", text: value };
};

const paragraph = (value?: string): JSONContent => {
  return {
    type: "paragraph",
    ...(value === undefined ? {} : { content: [text(value)] }),
  };
};

const TITLE = {
  type: "heading",
  attrs: { level: 1 },
  content: [text("Weekly plan")],
} satisfies JSONContent;

const WITH_BODY = {
  type: "doc",
  content: [TITLE, paragraph("Body")],
} satisfies JSONContent;

const WITH_LIST = {
  type: "doc",
  content: [
    TITLE,
    {
      type: "bulletList",
      content: [
        { type: "listItem", content: [paragraph("Point")] },
        { type: "listItem", content: [paragraph("Next")] },
      ],
    },
    paragraph("Tail"),
  ],
} satisfies JSONContent;

const ENDS_WITH_DIVIDER = {
  type: "doc",
  content: [TITLE, paragraph("Body"), { type: "horizontalRule" }],
} satisfies JSONContent;

// Состояние, которое сервер строит из content (ADR-0010, решение 6): с
// пустым абзацем в конце.
const getSeedState = (content: JSONContent): Uint8Array => {
  const seed = new Y.Doc();

  documentContentToYXmlFragment(
    documentContentValidationSchema.parse(addTrailingParagraph(content)),
    seed.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );

  return Y.encodeStateAsUpdate(seed);
};

const createClient = (
  state: Uint8Array,
  { isEditable = true }: { isEditable?: boolean } = {},
): Client => {
  const doc = new Y.Doc();
  const element = document.createElement("div");

  Y.applyUpdate(doc, state, REMOTE);
  document.body.append(element);

  const client: Client = {
    doc,
    sent: [],
    outbox: [],
    editor: new Editor({
      element,
      editable: isEditable,
      extensions: getDocumentExtensions("", {
        isEditable,
        collaboration: { document: doc },
      }),
    }),
  };

  doc.on("update", (update: Uint8Array, origin: unknown) => {
    if (origin !== REMOTE) {
      client.sent.push(update);
      client.outbox.push(update);
    }
  });
  clients.push(client);

  return client;
};

const createClients = (content: JSONContent): [Client, Client] => {
  const state = getSeedState(content);

  return [createClient(state), createClient(state)];
};

// Каждый клиент отправляет накопленное, сервер раздаёт остальным; пока
// кто-то отвечает правкой на полученную, круг повторяется.
const deliver = (): void => {
  for (let round = 0; round < 10; round += 1) {
    const pending = clients.filter((client) => client.outbox.length > 0);

    if (pending.length === 0) {
      return;
    }

    for (const from of pending) {
      for (const update of from.outbox.splice(0)) {
        for (const to of clients) {
          if (to !== from) {
            Y.applyUpdate(to.doc, update, REMOTE);
          }
        }
      }
    }
  }

  throw new Error("Clients keep answering each other's changes");
};

// Комната, как YjsRoom: Y.Doc сервера принимает обновления в порядке
// прихода, рассылает их остальным и после каждого чинит структуру только
// добавлением (shared getDocumentContentRepairs и
// applyDocumentContentRepairs); починка уходит всем, автору тоже.
const createRoom = (state: Uint8Array): Y.Doc => {
  const room = new Y.Doc();

  Y.applyUpdate(room, state);

  return room;
};

const repairRoom = (room: Y.Doc): Uint8Array | null => {
  const fragment = room.getXmlFragment(COLLABORATION_FRAGMENT_NAME);
  const repairs = getDocumentContentRepairs(
    yXmlFragmentToDocumentContent(fragment),
  );

  if (repairs.length === 0) {
    return null;
  }

  const updates: Uint8Array[] = [];
  const collect = (update: Uint8Array): void => {
    updates.push(update);
  };

  room.on("update", collect);
  room.transact(() => {
    applyDocumentContentRepairs(fragment, repairs);
  });
  room.off("update", collect);

  return Y.mergeUpdates(updates);
};

const deliverThroughRoom = (room: Y.Doc): void => {
  for (let round = 0; round < 10; round += 1) {
    const pending = clients.filter((client) => client.outbox.length > 0);

    if (pending.length === 0) {
      return;
    }

    for (const from of pending) {
      for (const update of from.outbox.splice(0)) {
        Y.applyUpdate(room, update, REMOTE);

        for (const to of clients) {
          if (to !== from) {
            Y.applyUpdate(to.doc, update, REMOTE);
          }
        }

        const repair = repairRoom(room);

        if (repair !== null) {
          for (const to of clients) {
            Y.applyUpdate(to.doc, repair, REMOTE);
          }
        }
      }
    }
  }

  throw new Error("Clients keep answering each other's changes");
};

const fragmentText = (doc: Y.Doc): string => {
  return doc
    .getXmlFragment(COLLABORATION_FRAGMENT_NAME)
    .toString()
    .replaceAll(String.fromCharCode(34), "'");
};

// Правка Y.Doc мимо редактора — так приходит правка клиента, у которого
// нормализаторы не сработали бы (или правка сервера).
const editFragment = (
  client: Client,
  change: (fragment: Y.XmlFragment) => void,
): void => {
  client.doc.transact(() => {
    change(client.doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME));
  });
};

const describeBlocks = (current: Editor): string[] => {
  const blocks: string[] = [];

  current.state.doc.forEach((block) => {
    blocks.push(`${block.type.name}:${block.textContent}`);
  });

  return blocks;
};

const positionIn = (current: Editor, value: string, offset = 0): number => {
  let position = -1;

  current.state.doc.descendants((node, nodePosition) => {
    if (position === -1 && node.isText && node.text?.includes(value)) {
      position = nodePosition + (node.text.indexOf(value) + offset);
    }
  });

  if (position === -1) {
    throw new Error(`"${value}" is not in the document`);
  }

  return position;
};

const press = (current: Editor, shortcut: string): void => {
  const parts = shortcut.split("-");
  const key = parts.at(-1) ?? shortcut;
  const event = new KeyboardEvent("keydown", {
    key,
    ctrlKey: parts.includes("Mod"),
    shiftKey: parts.includes("Shift"),
  });

  current.view.someProp("handleKeyDown", (handleKeyDown) => {
    return handleKeyDown(current.view, event);
  });
};

afterEach(() => {
  for (const client of clients.splice(0)) {
    client.editor.destroy();
    client.doc.destroy();
  }

  document.body.replaceChildren();
});

describe("два редактора над одной комнатой", () => {
  it("правка одного видна второму, и второй ничего не отправляет в ответ", () => {
    const [ada, alan] = createClients(WITH_BODY);

    ada.editor.commands.insertContentAt(
      positionIn(ada.editor, "Body", 4),
      " text",
    );
    deliver();

    expect(describeBlocks(alan.editor)).toEqual([
      "heading:Weekly plan",
      "paragraph:Body text",
    ]);
    expect(alan.sent).toEqual([]);
  });

  it("одновременный ввод в один абзац сходится у обоих", () => {
    const [ada, alan] = createClients(WITH_BODY);

    ada.editor.commands.insertContentAt(positionIn(ada.editor, "Body"), "A");
    alan.editor.commands.insertContentAt(
      positionIn(alan.editor, "Body", 4),
      "B",
    );
    deliver();

    expect(ada.editor.getJSON()).toEqual(alan.editor.getJSON());
    expect(describeBlocks(ada.editor)[1]).toBe("paragraph:ABodyB");
  });

  it("удалённая правка, после которой документ кончается разделителем, не добавляет абзац ни у одного", () => {
    const [ada, alan] = createClients(WITH_BODY);

    // Клиент без TrailingNode удалил последний абзац и вставил разделитель.
    editFragment(ada, (fragment) => {
      fragment.delete(fragment.length - 1, 1);
      fragment.insert(fragment.length, [new Y.XmlElement("horizontalRule")]);
    });
    ada.sent.length = 0;
    deliver();

    for (const client of [ada, alan]) {
      expect(describeBlocks(client.editor).at(-1)).toBe("horizontalRule:");
      expect(client.sent).toEqual([]);
    }
  });

  it("абзац после разделителя добавляет автор правки, и он приходит второму вместе с ней", () => {
    const [ada, alan] = createClients(WITH_BODY);

    ada.editor
      .chain()
      .setTextSelection(ada.editor.state.doc.content.size - 1)
      .setHorizontalRule()
      .run();
    deliver();

    for (const client of [ada, alan]) {
      expect(describeBlocks(client.editor).slice(-2)).toEqual([
        "horizontalRule:",
        "paragraph:",
      ]);
    }

    expect(alan.sent).toEqual([]);
  });

  it("одновременная первая правка двух клиентов не даёт двух пустых абзацев в конце", () => {
    const [ada, alan] = createClients(ENDS_WITH_DIVIDER);

    ada.editor.commands.insertContentAt(positionIn(ada.editor, "Body"), "A");
    alan.editor.commands.insertContentAt(positionIn(alan.editor, "Body"), "B");
    deliver();

    for (const client of [ada, alan]) {
      expect(describeBlocks(client.editor).slice(-2)).toEqual([
        "horizontalRule:",
        "paragraph:",
      ]);
    }
  });

  it("Undo (Mod-z) отменяет только свою правку, чужая остаётся", () => {
    const [ada, alan] = createClients(WITH_BODY);

    ada.editor.commands.insertContentAt(positionIn(ada.editor, "Body"), "A");
    deliver();
    alan.editor.commands.insertContentAt(
      positionIn(alan.editor, "Body", 4),
      "B",
    );
    deliver();
    press(ada.editor, "Mod-z");
    deliver();

    for (const client of [ada, alan]) {
      expect(describeBlocks(client.editor)[1]).toBe("paragraph:BodyB");
    }

    press(ada.editor, "Shift-Mod-z");
    deliver();
    expect(describeBlocks(alan.editor)[1]).toBe("paragraph:ABodyB");
  });

  // Ревью PR #39, тикет collaboration/05: y-tiptap удалял из Y.Doc элемент,
  // который ProseMirror не строит (пустой список после двух одновременных
  // удалений), у каждого клиента. Пункт, который третий клиент дописал в
  // тот же список в ту же секунду, уходил вместе со списком — у всех, а
  // Y.Doc viewer'а расходился с комнатой. Теперь клиент такой элемент
  // показывает дополненным (createAndFill) и в Y.Doc не пишет; комната
  // чинит его добавлением, и починка приходит всем.
  it("слияние, которое опустошило список: никто не удаляет список, пункт третьего клиента есть у всех, viewer равен комнате", () => {
    const state = getSeedState(WITH_LIST);
    const room = createRoom(state);
    const ada = createClient(state);
    const alan = createClient(state);
    const grace = createClient(state);
    const viewer = createClient(state, { isEditable: false });

    // Ada удаляет первый пункт, Alan второй, Grace дописывает третий — в
    // одну секунду, ни один ещё не видел правок других.
    ada.editor.commands.deleteRange({
      from: positionIn(ada.editor, "Point") - 2,
      to: positionIn(ada.editor, "Next") - 2,
    });
    alan.editor.commands.deleteRange({
      from: positionIn(alan.editor, "Next") - 2,
      to: positionIn(alan.editor, "Tail") - 3,
    });
    grace.editor.commands.insertContentAt(
      positionIn(grace.editor, "Next") + "Next".length + 2,
      { type: "listItem", content: [paragraph("Third")] },
    );

    const sent = [ada, alan, grace].map((client) => client.sent.length);

    deliverThroughRoom(room);

    // Никто не ответил своей правкой на чужие: список никто не удалил.
    expect([ada, alan, grace].map((client) => client.sent.length)).toEqual(
      sent,
    );
    expect(viewer.sent).toEqual([]);

    const roomState = fragmentText(room);

    expect(roomState).toContain("Third");
    expect(roomState).toContain("<bulletlist>");

    for (const client of [ada, alan, grace, viewer]) {
      expect(fragmentText(client.doc)).toBe(roomState);
      expect(client.editor.getText()).toContain("Third");
      expect(describeBlocks(client.editor)[1]).toMatch(/^bulletList:/u);
    }
  });

  it("опустевший список до починки комнаты: показан с пустым пунктом, в Y.Doc ничего не записано", () => {
    const [ada, alan] = createClients(WITH_LIST);

    ada.editor.commands.deleteRange({
      from: positionIn(ada.editor, "Point") - 2,
      to: positionIn(ada.editor, "Next") - 2,
    });
    alan.editor.commands.deleteRange({
      from: positionIn(alan.editor, "Next") - 2,
      to: positionIn(alan.editor, "Tail") - 3,
    });
    // Без комнаты: правки доходят напрямую, починки нет.
    deliver();

    for (const client of [ada, alan]) {
      expect(client.sent).toHaveLength(1);
      expect(describeBlocks(client.editor)).toEqual([
        "heading:Weekly plan",
        "bulletList:",
        "paragraph:Tail",
      ]);
      expect(fragmentText(client.doc)).toBe(
        "<heading level='1'>Weekly plan</heading><bulletlist></bulletlist><paragraph>Tail</paragraph>",
      );
    }

    // Правка в другом месте до починки не трогает пустой список в Y.Doc.
    ada.editor.commands.insertContentAt(positionIn(ada.editor, "Tail"), "X");
    deliver();

    expect(fragmentText(alan.doc)).toContain("<bulletlist></bulletlist>");
    expect(fragmentText(alan.doc)).toContain("XTail");
  });
});

describe("нормализаторы не трогают удалённую transaction", () => {
  const listWith = (start: number): Y.XmlElement => {
    const list = new Y.XmlElement("orderedList");
    const item = new Y.XmlElement("listItem");
    const line = new Y.XmlElement("paragraph");

    line.insert(0, [new Y.XmlText("One")]);
    item.insert(0, [line]);
    list.setAttribute("start", start as unknown as string);
    list.insert(0, [item]);

    return list;
  };

  const codeBlockWith = (language: string): Y.XmlElement => {
    const block = new Y.XmlElement("codeBlock");

    block.setAttribute("language", language);
    block.insert(0, [new Y.XmlText("let x;")]);

    return block;
  };

  const tableWith = (colspan: number): Y.XmlElement => {
    const table = new Y.XmlElement("table");
    const row = new Y.XmlElement("tableRow");
    const cell = new Y.XmlElement("tableCell");
    const line = new Y.XmlElement("paragraph");

    line.insert(0, [new Y.XmlText("A1")]);
    cell.setAttribute("colspan", colspan as unknown as string);
    cell.setAttribute("rowspan", 1 as unknown as string);
    cell.insert(0, [line]);
    row.insert(0, [cell]);
    table.insert(0, [row]);

    return table;
  };

  it.each([
    [
      "нумерованный список со start: NaN",
      (): Y.XmlElement => listWith(Number.NaN),
    ],
    ["блок кода с чужим языком", (): Y.XmlElement => codeBlockWith("cobol")],
    ["таблица с colspan 99", (): Y.XmlElement => tableWith(99)],
  ])("%s не создаёт локального update", (_name, create) => {
    const [ada, alan] = createClients(WITH_BODY);

    editFragment(ada, (fragment) => {
      fragment.insert(2, [create()]);
    });
    ada.sent.length = 0;
    deliver();

    expect(alan.sent).toEqual([]);
    expect(ada.sent).toEqual([]);
  });

  it("таблица со строкой короче остальных: fixTables не чинит её у получателя, документ редактора равен Y.Doc", () => {
    const [ada, alan] = createClients(WITH_BODY);
    const cell = (value: string): Y.XmlElement => {
      const element = new Y.XmlElement("tableCell");
      const line = new Y.XmlElement("paragraph");

      line.insert(0, [new Y.XmlText(value)]);
      element.setAttribute("colspan", 1 as unknown as string);
      element.setAttribute("rowspan", 1 as unknown as string);
      element.insert(0, [line]);

      return element;
    };
    const row = (...cells: Y.XmlElement[]): Y.XmlElement => {
      const element = new Y.XmlElement("tableRow");

      element.insert(0, cells);

      return element;
    };

    editFragment(ada, (fragment) => {
      const table = new Y.XmlElement("table");

      // Как после одновременных «добавить столбец» и «добавить строку».
      table.insert(0, [row(cell("A1"), cell("B1")), row(cell("A2"))]);
      fragment.insert(2, [table]);
    });
    ada.sent.length = 0;
    deliver();

    // Починка fixTables, добавленная к удалённой transaction, в Y.Doc не
    // ушла бы (y-tiptap не пишет пачку с удалённой правкой), а документ
    // редактора разошёлся бы с Y.Doc: у получателя строка так и короче.
    for (const client of [ada, alan]) {
      const table = client.editor.state.doc.child(2);

      expect(table.type.name).toBe("table");
      expect(table.child(1).childCount).toBe(1);
    }

    expect(alan.sent).toEqual([]);
    expect(ada.sent).toEqual([]);
  });

  it("BlankDocumentTitle на удалённом «выделить всё и удалить» не создаёт update у получателя", () => {
    const [ada, alan] = createClients(WITH_BODY);

    editFragment(ada, (fragment) => {
      fragment.delete(0, fragment.length);
      fragment.insert(0, [new Y.XmlElement("paragraph")]);
    });
    ada.sent.length = 0;
    deliver();

    expect(describeBlocks(alan.editor)).toEqual(["paragraph:"]);
    expect(alan.sent).toEqual([]);
    expect(ada.sent).toEqual([]);
  });

  it("свой «выделить всё и удалить» возвращает название, и второй получает его готовым", () => {
    const [ada, alan] = createClients(WITH_BODY);

    ada.editor.chain().selectAll().deleteSelection().run();
    deliver();

    for (const client of [ada, alan]) {
      expect(describeBlocks(client.editor)).toEqual(["heading:", "paragraph:"]);
    }

    expect(alan.sent).toEqual([]);
  });
});

describe("DocumentTitleDelete с Collaboration", () => {
  it("Backspace с выделением от начала названия: название остаётся первым H1", () => {
    const [ada, alan] = createClients(WITH_LIST);

    ada.editor.commands.setTextSelection({
      from: 1,
      to: positionIn(ada.editor, "Point", 2),
    });
    press(ada.editor, "Backspace");
    deliver();

    for (const client of [ada, alan]) {
      expect(describeBlocks(client.editor)).toEqual([
        "heading:int",
        "bulletList:Next",
        "paragraph:Tail",
      ]);
    }
  });
});

describe("viewer", () => {
  it("видит правки вживую и не отправляет ни одного update", () => {
    const state = getSeedState(WITH_LIST);
    const ada = createClient(state);
    const viewer = createClient(state, { isEditable: false });

    ada.editor.commands.insertContentAt(positionIn(ada.editor, "Tail"), "X");
    ada.editor.chain().selectAll().deleteSelection().run();
    deliver();

    expect(describeBlocks(viewer.editor)).toEqual(describeBlocks(ada.editor));
    expect(viewer.editor.isEditable).toBe(false);
    expect(viewer.sent).toEqual([]);
  });

  it("команда в редакторе только для чтения не меняет ни документ, ни Y.Doc", () => {
    const state = getSeedState(WITH_BODY);
    const viewer = createClient(state, { isEditable: false });
    const before = describeBlocks(viewer.editor);

    viewer.editor.commands.insertContentAt(1, "X");
    viewer.editor.chain().selectAll().deleteSelection().run();

    expect(describeBlocks(viewer.editor)).toEqual(before);
    expect(viewer.sent).toEqual([]);
  });

  it("редактор, ставший только для чтения (конечное состояние), перестаёт писать в Y.Doc", () => {
    const [ada] = createClients(WITH_BODY);

    ada.editor.setEditable(false);
    ada.editor.commands.insertContentAt(1, "X");

    expect(describeBlocks(ada.editor)[0]).toBe("heading:Weekly plan");
    expect(ada.sent).toEqual([]);
  });
});
