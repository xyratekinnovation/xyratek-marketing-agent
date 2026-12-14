-- Runs once, the first time the database volume is created.
-- vector:   embeddings for lookalike search (Voyage)
-- pgcrypto: gen_random_uuid() for primary keys
-- citext:   case-insensitive emails and domains
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
