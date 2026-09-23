-- bun test runs against this database, never against the working one.
-- The postgres image creates only POSTGRES_DB, so the test database is made here.
CREATE DATABASE driftless_test OWNER driftless;
