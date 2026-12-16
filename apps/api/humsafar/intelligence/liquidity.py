"""Cash projection and shortage risk. Thousands of possible fortnights, summarised honestly."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

import numpy as np

PATHS = 600


@dataclass(frozen=True)
class CashProjection:
    days: list[date]
    inflow: np.ndarray
    outflow: np.ndarray
    low: np.ndarray
    mid: np.ndarray
    high: np.ndarray
    shortfall_risk: float  # share of simulated paths that dip below the reserve
    lowest_day: date
    lowest_mid: int
    lowest_low: int


def project(
    opening: int,
    days: list[date],
    sales: np.ndarray,
    sigma: float,
    other_in: np.ndarray,
    committed: np.ndarray,
    uncertain: np.ndarray,
    everyday: int,
    reserve: int,
) -> CashProjection:
    """Simulate end-of-day balances.

    ``committed`` outflows are exact invoices. ``uncertain`` ones are predictions, so they vary.
    The first day may be partial. Callers scale its sales before passing them in.
    """
    rng = np.random.default_rng(11)
    n = len(days)
    shock = rng.normal(0, sigma, (PATHS, n)) + rng.normal(0, sigma * 0.35, (PATHS, 1))
    income = sales * np.maximum(0.2, 1 + shock)
    arrivals = other_in * rng.binomial(1, 0.8, (PATHS, n))  # Some customers will not pay on time.
    bills = committed + uncertain * np.maximum(0.5, rng.normal(1, 0.1, (PATHS, n)))
    petty = everyday * rng.gamma(2.0, 0.5, (PATHS, n))
    balances = opening + np.cumsum(income + arrivals - bills - petty, axis=1)

    inflow = sales + other_in * 0.8
    outflow = committed + uncertain + everyday
    mid = opening + np.cumsum(inflow - outflow)
    low, high = np.percentile(balances, [10, 90], axis=0)
    index = int(np.argmin(mid))
    return CashProjection(
        days=days,
        inflow=inflow,
        outflow=outflow,
        low=np.minimum(low, mid),
        mid=mid,
        high=np.maximum(high, mid),
        shortfall_risk=round(float(np.mean(balances.min(axis=1) < reserve)), 3),
        lowest_day=days[index],
        lowest_mid=int(mid[index]),
        lowest_low=int(low.min()),
    )
