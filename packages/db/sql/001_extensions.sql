-- 필수 확장: uuid 생성, 트리(ltree), 벡터 유사도(pgvector)
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS ltree;      -- 요청 트리 경로
CREATE EXTENSION IF NOT EXISTS vector;     -- 중복탐지 임베딩
