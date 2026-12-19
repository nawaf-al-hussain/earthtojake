-- Daily tallies of the load funnel and of failures. No row describes a visit.
CREATE TABLE IF NOT EXISTS load_counts (
  day TEXT NOT NULL,
  device TEXT NOT NULL,
  gpu TEXT NOT NULL,
  kind TEXT NOT NULL,
  detail TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, device, gpu, kind, detail)
) WITHOUT ROWID;
