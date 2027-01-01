-- Local development and tests only. In production the same three roles are
-- created by whoever runs the database, with strong passwords.
-- None of them may be a superuser or bypass row-level security.
create role vento_owner    login password 'local-only' nosuperuser nobypassrls;
create role vento_app      login password 'local-only' nosuperuser nobypassrls;
create role vento_platform login password 'local-only' nosuperuser nobypassrls;
create database vento_dev owner vento_owner;
-- One for each test suite, so they can run at the same time.
create database vento_test_db owner vento_owner;
create database vento_test_api owner vento_owner;
create database vento_test_e2e owner vento_owner;
