-- The assistant can now say which uploaded documents wait for the owner. It reads only what the documents page shows:
-- the file's name, its state, why it could not be read, and the date, total and category that were read. Not the
-- storage key, the checksum or anything else of the file itself.
GRANT SELECT (id, business_id, filename, status, created_at, read_failure, issue_date, total_amount, suggested_category)
    ON document TO tameio_assistant;
