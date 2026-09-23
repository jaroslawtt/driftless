const TEST_DATABASE_SUFFIX = "_test";

// True only for a parseable URL whose database name ends with "_test".
// Tests write to the database, so anything else is treated as the working one.
const isTestDatabaseUrl = (url: string): boolean => {
  if (!URL.canParse(url)) {
    return false;
  }

  const databaseName = decodeURIComponent(new URL(url).pathname.slice(1));

  return (
    databaseName.length > TEST_DATABASE_SUFFIX.length &&
    databaseName.endsWith(TEST_DATABASE_SUFFIX)
  );
};

export { isTestDatabaseUrl, TEST_DATABASE_SUFFIX };
