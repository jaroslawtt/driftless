import { type ActionResult } from "~/libs/types/types";

const DEFAULT_API_BASE_URL = "http://localhost:3001";
const GENERIC_ERROR_MESSAGE = "Something went wrong. Please try again.";

type ErrorResponse = {
  message?: string;
};

/**
 * Server-side POST to the backend. Runs inside server actions only, so the
 * backend URL never reaches the browser and no CORS is involved.
 */
const requestApi = async <T>(
  path: string,
  payload: unknown,
): Promise<ActionResult<T>> => {
  const baseUrl = process.env["API_BASE_URL"] ?? DEFAULT_API_BASE_URL;

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const error = (await response
        .json()
        .catch(() => null)) as ErrorResponse | null;

      return {
        status: "error",
        message: error?.message ?? GENERIC_ERROR_MESSAGE,
      };
    }

    return { status: "success", data: (await response.json()) as T };
  } catch {
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }
};

export { GENERIC_ERROR_MESSAGE, requestApi };
