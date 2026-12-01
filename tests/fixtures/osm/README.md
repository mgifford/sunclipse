# OSM fixtures

This directory intentionally contains no raw OpenStreetMap extract.

The Bangkok validation used a real extract from the official OSM API around a
**public park reference point**, not the observer's coordinates. The raw extract
is not committed because:

- it is a multi-megabyte ODbL database extract and would bloat the static site;
- publishing it could imply that the park reference point is the observer's
  location;
- the deterministic tests should not depend on a mutable live database.

The committed unit and browser tests use synthetic geometry. They exercise the
same parser, multipolygon assembly, height handling and angular algorithms as
the real extract. The real names and bearings that were verified are recorded in
[`docs/reviews/bangkok-validation.md`](../../../docs/reviews/bangkok-validation.md),
with the retrieval date and method.

If a real extract is added later, it must:

- use a public or authorized reference point;
- carry the ODbL attribution and a retrieval date;
- be small enough for the repository;
- not include the observer's precise personal coordinates without publication
  authorization.
