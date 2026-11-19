import { GoogleSignInRule } from "@shared/index";
import { type cookies } from "next/headers";
import { z } from "zod";
import {
  GOOGLE_COOKIE_MAX_AGE_SECONDS,
  GOOGLE_LINK_COOKIE_NAME,
  GOOGLE_LINK_COOKIE_PATH,
  GOOGLE_OAUTH_COOKIE_NAME,
  GOOGLE_OAUTH_COOKIE_PATH,
  GoogleFlowIntent,
} from "../constants/constants";

type CookieStore = Awaited<ReturnType<typeof cookies>>;

const googleFlowValidationSchema = z.strictObject({
  state: z.string().min(1),
  nonce: z.string().min(1),
  codeVerifier: z.string().min(1),
  next: z.string().nullable(),
  intent: z.enum(Object.values(GoogleFlowIntent)),
});

const googleLinkValidationSchema = z.strictObject({
  linkToken: z.string().regex(GoogleSignInRule.LINK_TOKEN_PATTERN),
  email: z.string().min(1),
});

type GoogleFlow = z.infer<typeof googleFlowValidationSchema>;
type GoogleLink = z.infer<typeof googleLinkValidationSchema>;

// The attributes a delete must repeat (name, path, and Secure/SameSite) so
// the browser matches the cookie; a set adds `maxAge`. httpOnly keeps both away from scripts. Lax: the callback is a top-level
// navigation from another site, and a Lax cookie rides on it (Strict would
// not). Secure everywhere but development, as the session cookie.
const getAttributes = (
  path: string,
): {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: string;
} => {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV !== "development",
    sameSite: "lax",
    path,
  };
};

// A broken, foreign or missing value is no cookie at all.
const parseJson = <T>(
  schema: z.ZodType<T>,
  value: string | undefined,
): T | null => {
  if (value === undefined) {
    return null;
  }

  try {
    const parsed = schema.safeParse(JSON.parse(value));

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

const setGoogleFlowCookie = (store: CookieStore, flow: GoogleFlow): void => {
  store.set({
    name: GOOGLE_OAUTH_COOKIE_NAME,
    value: JSON.stringify(flow),
    ...getAttributes(GOOGLE_OAUTH_COOKIE_PATH),
    maxAge: GOOGLE_COOKIE_MAX_AGE_SECONDS,
  });
};

const readGoogleFlowCookie = (store: CookieStore): GoogleFlow | null => {
  return parseJson(
    googleFlowValidationSchema,
    store.get(GOOGLE_OAUTH_COOKIE_NAME)?.value,
  );
};

const deleteGoogleFlowCookie = (store: CookieStore): void => {
  store.delete({
    name: GOOGLE_OAUTH_COOKIE_NAME,
    ...getAttributes(GOOGLE_OAUTH_COOKIE_PATH),
  });
};

const setGoogleLinkCookie = (store: CookieStore, link: GoogleLink): void => {
  store.set({
    name: GOOGLE_LINK_COOKIE_NAME,
    value: JSON.stringify(link),
    ...getAttributes(GOOGLE_LINK_COOKIE_PATH),
    maxAge: GOOGLE_COOKIE_MAX_AGE_SECONDS,
  });
};

const readGoogleLinkCookie = (store: CookieStore): GoogleLink | null => {
  return parseJson(
    googleLinkValidationSchema,
    store.get(GOOGLE_LINK_COOKIE_NAME)?.value,
  );
};

const deleteGoogleLinkCookie = (store: CookieStore): void => {
  store.delete({
    name: GOOGLE_LINK_COOKIE_NAME,
    ...getAttributes(GOOGLE_LINK_COOKIE_PATH),
  });
};

export {
  deleteGoogleFlowCookie,
  deleteGoogleLinkCookie,
  type GoogleFlow,
  type GoogleLink,
  readGoogleFlowCookie,
  readGoogleLinkCookie,
  setGoogleFlowCookie,
  setGoogleLinkCookie,
};
