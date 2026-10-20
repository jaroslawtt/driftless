-- Custom SQL migration file, put your code below! --
-- Trigram operator classes for the GIN indexes on documents.title and
-- documents.excerpt (ADR-0012, decision 2). Trusted since PostgreSQL 13:
-- the database owner creates it without superuser.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
