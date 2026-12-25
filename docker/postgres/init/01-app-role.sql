-- Local development only (runs once, when the docker volume is created).
-- The API connects as javob_app so Row Level Security applies; migrations run as the owner `javob`.
-- On staging/production the DB admin creates this role with a real password instead.
CREATE ROLE javob_app LOGIN PASSWORD 'javob_app' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
