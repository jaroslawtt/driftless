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
  history: {
    // Strict mode (ADR-0017, decision 6): restore on, old protocol refused.
    restoreEnabled: boolean;
  };
  database: {
    url: string;
  };
};

export { type AppConfig };
