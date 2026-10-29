type UserSignUpResponseDto = {
  message: string;
  // The signed-in user's id, no secret: the browser writes it as the last
  // signed-in user of its local copies (ADR-0014, decision 7).
  userId: string;
  email: string;
};

export { type UserSignUpResponseDto };
