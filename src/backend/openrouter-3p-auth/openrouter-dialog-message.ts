export type OpenRouterDialogMessage =
  | { type: "authorization_code"; code: string }
  | { type: "authorization_error"; message: string };
