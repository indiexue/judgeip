-- Remove zero-count buckets left behind by historical data or interrupted cleanup.
DELETE FROM ranking_counts WHERE count <= 0;
