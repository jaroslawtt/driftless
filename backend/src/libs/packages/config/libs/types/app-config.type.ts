type AppConfig = {
  app: {
    port: number;
  };
  collaboration: {
    frontendOrigin: string;
  };
  database: {
    url: string;
  };
};

export { type AppConfig };
