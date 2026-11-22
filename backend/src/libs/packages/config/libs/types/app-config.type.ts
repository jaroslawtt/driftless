type AppConfig = {
  attachments: {
    // Where the files of attachments live (ADR-0022, decision 1).
    dir: string;
  };
  app: {
    port: number;
  };
  collaboration: {
    frontendOrigin: string;
  };
  // null: Google sign-in is off (ADR-0026, decision 10).
  google: {
    clientId: string;
    clientSecret: string;
    issuer: string;
    // FRONTEND_ORIGIN + the callback path.
    redirectUri: string;
  } | null;
  history: {
    // Strict mode (ADR-0017, decision 6): restore on, old protocol refused.
    restoreEnabled: boolean;
  };
  webPublishing: {
    // ADR-0029, decision 15: the publication routes answer only when on.
    enabled: boolean;
  };
  mail: {
    // The sender address (ADR-0024, decision 2).
    from: string;
    // null: no SMTP_HOST, nothing is sent.
    smtp: { host: string; port: number } | null;
  };
  database: {
    url: string;
  };
};

export { type AppConfig };
