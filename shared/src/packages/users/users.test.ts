import { describe, expect, it } from "vitest";
import { UserValidationMessage, UserValidationRule } from "./libs/enums/enums";
import {
  userSignInValidationSchema,
  userSignUpValidationSchema,
} from "./libs/validation-schemas/validation-schemas";

// Тексты пишутся литералами, а не через UserValidationMessage: сравнение с той же
// константой, которую проверяешь, проходит и после её правки — обе стороны равенства
// едут вместе. Сообщения — контракт: backend и frontend показывают ровно эти строки,
// и менять их молча нельзя.
const MESSAGE = {
  EMAIL_REQUIRED: "Email is required",
  EMAIL_INVALID: "Enter a valid email address",
  EMAIL_TAKEN: "An account with this email already exists",
  INVALID_CREDENTIALS: "Invalid email or password",
  PASSWORD_REQUIRED: "Password is required",
  PASSWORD_TOO_SHORT: "Password must be at least 8 characters",
  FULL_NAME_INVALID_CHARACTERS:
    "Full name contains characters that are not allowed",
} as const;

const messagesFor = (input: unknown): string[] => {
  const result = userSignInValidationSchema.safeParse(input);
  return result.success
    ? []
    : result.error.issues.map((issue) => issue.message);
};

describe("UserValidationMessage", () => {
  it("хранит тексты, на которые рассчитывают backend и frontend", () => {
    expect(UserValidationMessage.EMAIL_REQUIRED).toBe(MESSAGE.EMAIL_REQUIRED);
    expect(UserValidationMessage.EMAIL_INVALID).toBe(MESSAGE.EMAIL_INVALID);
    expect(UserValidationMessage.EMAIL_TAKEN).toBe(MESSAGE.EMAIL_TAKEN);
    expect(UserValidationMessage.INVALID_CREDENTIALS).toBe(
      MESSAGE.INVALID_CREDENTIALS,
    );
    expect(UserValidationMessage.FULL_NAME_INVALID_CHARACTERS).toBe(
      MESSAGE.FULL_NAME_INVALID_CHARACTERS,
    );
    expect(UserValidationMessage.PASSWORD_REQUIRED).toBe(
      MESSAGE.PASSWORD_REQUIRED,
    );
    expect(UserValidationMessage.PASSWORD_TOO_SHORT).toBe(
      MESSAGE.PASSWORD_TOO_SHORT,
    );
  });

  // Число в тексте и правило PASSWORD_MIN_LENGTH живут порознь: текст говорит
  // «at least 8 characters», а длину задаёт отдельная константа. Правка одной из
  // них без другой — расхождение, которое видит только пользователь.
  it("держит текст PASSWORD_TOO_SHORT согласованным с правилом", () => {
    expect(UserValidationMessage.PASSWORD_TOO_SHORT).toContain(
      String(UserValidationRule.PASSWORD_MIN_LENGTH),
    );
  });
});

describe("userSignInValidationSchema", () => {
  it("принимает корректную пару email и пароля", () => {
    const result = userSignInValidationSchema.safeParse({
      email: "ada@example.com",
      password: "lovelace1",
    });

    expect(result.success).toBe(true);
  });

  it("обрезает пробелы вокруг email", () => {
    const result = userSignInValidationSchema.safeParse({
      email: "  ada@example.com  ",
      password: "lovelace1",
    });

    expect(result.success).toBe(true);
    expect(result.success && result.data.email).toBe("ada@example.com");
  });

  it("отвергает пустой email", () => {
    expect(messagesFor({ email: "", password: "lovelace1" })).toContain(
      MESSAGE.EMAIL_REQUIRED,
    );
  });

  it("отвергает email без домена", () => {
    expect(messagesFor({ email: "ada", password: "lovelace1" })).toContain(
      MESSAGE.EMAIL_INVALID,
    );
  });

  it("отвергает пустой пароль", () => {
    expect(messagesFor({ email: "ada@example.com", password: "" })).toContain(
      MESSAGE.PASSWORD_REQUIRED,
    );
  });

  it("отвергает пароль короче восьми символов", () => {
    expect(
      messagesFor({ email: "ada@example.com", password: "short" }),
    ).toContain(MESSAGE.PASSWORD_TOO_SHORT);
  });
});

// Управляющие символы (U+0000–U+001F, U+007F) не проходят схему: Postgres
// отвергает U+0000 в text, и backend отвечал на такое имя 500.
describe("управляющие символы", () => {
  const SIGN_UP = {
    fullName: "Ada Lovelace",
    email: "ada@example.com",
    password: "lovelace1",
    hasAcceptedTerms: true,
  };

  const signUpMessagesFor = (input: Record<string, unknown>): string[] => {
    const result = userSignUpValidationSchema.safeParse({
      ...SIGN_UP,
      ...input,
    });
    return result.success
      ? []
      : result.error.issues.map((issue) => issue.message);
  };

  it.each([
    "Ada\u0000Lovelace",
    "Ada\tLovelace",
    "Ada\u001FLovelace",
    "Ada\u007FLovelace",
  ])("sign-up отвергает имя %j", (fullName) => {
    expect(signUpMessagesFor({ fullName })).toContain(
      MESSAGE.FULL_NAME_INVALID_CHARACTERS,
    );
  });

  it("sign-up принимает имя с не-ASCII буквами и пробелами", () => {
    expect(signUpMessagesFor({ fullName: "Zoë Ångström-Łukasz" })).toEqual([]);
  });

  it("sign-up отвергает email с U+0000", () => {
    expect(signUpMessagesFor({ email: "ada\u0000@example.com" })).toContain(
      MESSAGE.EMAIL_INVALID,
    );
  });

  it("sign-in отвергает email с U+0000 и U+007F", () => {
    expect(
      messagesFor({ email: "ada\u0000@example.com", password: "lovelace1" }),
    ).toContain(MESSAGE.EMAIL_INVALID);
    expect(
      messagesFor({ email: "ada@exa\u007Fmple.com", password: "lovelace1" }),
    ).toContain(MESSAGE.EMAIL_INVALID);
  });
});

// Имя расходится по присутствию в каждое сообщение комнаты (тикет
// collaboration/04): у него есть верхняя граница.
describe("userSignUpValidationSchema: длина имени", () => {
  const BASE = {
    email: "ada@example.com",
    password: "lovelace1",
    hasAcceptedTerms: true,
  };

  it("принимает имя ровно в FULL_NAME_MAX_LENGTH символов", () => {
    expect(
      userSignUpValidationSchema.safeParse({
        ...BASE,
        fullName: "a".repeat(UserValidationRule.FULL_NAME_MAX_LENGTH),
      }).success,
    ).toBe(true);
  });

  it("отвергает имя длиннее, с текстом, где названа граница", () => {
    const result = userSignUpValidationSchema.safeParse({
      ...BASE,
      fullName: "a".repeat(UserValidationRule.FULL_NAME_MAX_LENGTH + 1),
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map(({ message }) => message)).toEqual([
      UserValidationMessage.FULL_NAME_TOO_LONG,
    ]);
    expect(UserValidationMessage.FULL_NAME_TOO_LONG).toContain(
      String(UserValidationRule.FULL_NAME_MAX_LENGTH),
    );
  });
});
