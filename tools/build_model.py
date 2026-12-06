#!/usr/bin/env python3
"""Fit model.json from kit practice snapshots. Requires numpy and sibling fit3.py."""
import json
import sys
from pathlib import Path
import numpy as np
from fit3 import BASE, design, fit_logit, load

RANKED = ["g3", "g7", "slope14", "spike", "fav_ratio", "session", "log_level", "need", "vol", "young_ratio"]
SQUARED = ["log_level", "need", "g3", "fav_ratio", "session"]

def pct_rank(col):
    order = sorted(range(len(col)), key=lambda i: (col[i], i))
    out = np.zeros(len(col))
    for pos, i in enumerate(order): out[i] = pos / max(1, len(col) - 1)
    return out

def design2(X):
    return np.hstack([design(X)] + [pct_rank(X[:, BASE.index(name)])[:, None] for name in RANKED])

def main():
    cases = load()
    X = np.vstack([c["X"] for c in cases])
    y = np.concatenate([c["bo"] for c in cases])
    coef, intercept = fit_logit(design2(X), y, 1.0)
    model = {
        "features": BASE, "squared": SQUARED, "ranked": RANKED,
        "coef": [round(float(x), 8) for x in coef], "intercept": round(float(intercept), 8),
        "week": {"none_med_slope_below": -0.010, "quiet_frac_up_below": 0.55, "normal_frac_up_below": 0.78, "picks": {"none": 0, "quiet": 3, "normal": 5, "viral": 10}},
        "rules": {"breakout_visits": 100000, "eligible_below": 25000, "max_picks": 10},
    }
    out = Path(sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else "model.json")
    out.write_text(json.dumps(model, indent=1) + "\n")

if __name__ == "__main__": main()
