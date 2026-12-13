// Snapshot of the derelicts' orbits (CelesTrak, 13 Dec 2026), used when today's debris.json lacks them.
// The daily build refreshes them (data/fetch_data.py, key "derelicts").
import type { Omm } from "./satellites";

export const DERELICTS_FALLBACK: Omm[] = [
  {
    "OBJECT_NAME": "ENVISAT",
    "OBJECT_ID": "2002-009A",
    "EPOCH": "2026-12-13T09:01:45.674112",
    "MEAN_MOTION": 14.39100989,
    "ECCENTRICITY": 0.000107,
    "INCLINATION": 98.409,
    "RA_OF_ASC_NODE": 294.9047,
    "ARG_OF_PERICENTER": 83.797,
    "MEAN_ANOMALY": 83.2791,
    "NORAD_CAT_ID": 27386
  },
  {
    "OBJECT_NAME": "H-2A R/B",
    "OBJECT_ID": "2009-002J",
    "EPOCH": "2026-12-13T09:56:15.623808",
    "MEAN_MOTION": 15.03166837,
    "ECCENTRICITY": 0.0029401,
    "INCLINATION": 98.2037,
    "RA_OF_ASC_NODE": 23.1087,
    "ARG_OF_PERICENTER": 262.8292,
    "MEAN_ANOMALY": 96.9588,
    "NORAD_CAT_ID": 33500
  },
  {
    "OBJECT_NAME": "SL-16 R/B",
    "OBJECT_ID": "1992-076B",
    "EPOCH": "2026-12-13T08:49:33.733920",
    "MEAN_MOTION": 14.1688994,
    "ECCENTRICITY": 0.0011779,
    "INCLINATION": 71.0005,
    "RA_OF_ASC_NODE": 321.325,
    "ARG_OF_PERICENTER": 19.9771,
    "MEAN_ANOMALY": 129.8147,
    "NORAD_CAT_ID": 22220
  }
];
