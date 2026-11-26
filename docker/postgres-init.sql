-- Separate database for integration / e2e tests so they never touch development data.
CREATE DATABASE ticket_monitor_test OWNER ticket;
