import { describe, expect, it } from "vitest";
import { UserValidationMessage, UserValidationRule } from "./libs/enums/enums";
import { userSignInValidationSchema } from "./libs/validation-schemas/validation-schemas";

// Тексты пишутся литералами, а не через UserValidationMessage: сравнение с той же
// константой, которую проверяешь, проходит и после её правки — обе стороны равенства
// едут вместе. Сообщения — контракт: backend и frontend показывают ровно эти строки,
// и менять их молча нельзя.
const MESSAGE = {
  EMAIL_REQUIRED: "Email is required",
  EMAIL_INVALID: "Enter a valid email address",
  EMAIL_TAKEN: "An account with this email already exists",
  PASSWORD_REQUIRED: "Password is required",
  PASSWORD_TOO_SHORT: "Password must be at least 8 characters",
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
