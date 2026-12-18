# Preserve configuration and remove execution paths

Status: resolved

Protect legacy settings and credentials. Remove dedicated command, protocol, transport, service and storage implementations.

## Comments

The base branch includes the released library. The development branch adds two switches and six Agent tool IDs that also need to round-trip.

## Answer

`4a56505` separated persisted IDs from active capabilities. `b30b2c1` protected both archived credential references. `0161f65` removed the product implementation and public execution paths. See the [verification report](../report.md).
