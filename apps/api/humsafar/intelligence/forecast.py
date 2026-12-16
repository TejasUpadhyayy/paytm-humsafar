"""Revenue and expense forecasting with an honest backtest.

Two candidates compete on the last four weeks: a ridge regression on calendar features, and the
average of the same weekday over recent weeks. Whichever was more accurate makes the forecast, and
its own past errors set the uncertainty range.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge

from humsafar.seed.demand import FESTIVALS

FOLDS = 4
FOLD_DAYS = 7


@dataclass(frozen=True)
class DailyForecast:
    days: list[date]
    mid: np.ndarray  # paise
    sigma: float  # relative error of one day
    model: str
    mape: float
    baseline_mape: float
    history_days: int

    @property
    def low(self) -> np.ndarray:
        return self.mid * max(0.0, 1 - 1.28 * self.sigma)

    @property
    def high(self) -> np.ndarray:
        return self.mid * (1 + 1.28 * self.sigma)


# A shopkeeper's common knowledge: which festivals fill the shop. Not a fitted quantity.
_MAJOR = frozenset({"Diwali", "Ganesh Chaturthi"})


def _festival_lead(day: date) -> float:
    strength = 0.0
    for when, (name, _) in FESTIVALS.items():
        lead = (when - day).days
        if 0 <= lead <= 5:
            strength = max(strength, (1.0 if name in _MAJOR else 0.35) * (1 - lead / 6))
    return strength


def features(days: list[date], origin: date) -> np.ndarray:
    rows = []
    for day in days:
        row = [1.0 if day.weekday() == w else 0.0 for w in range(7)]
        row += [
            (day - origin).days / 100,
            1.0 if day.day <= 7 else 0.0,
            1.0 if day.day >= 24 else 0.0,
            _festival_lead(day),
        ]
        rows.append(row)
    return np.array(rows)


def _ridge(train: pd.Series, days: list[date]) -> np.ndarray:
    origin = train.index[0]
    model = Ridge(alpha=1.0)
    model.fit(features(list(train.index), origin), train.to_numpy(dtype=float))
    return np.asarray(np.maximum(0, model.predict(features(days, origin))))


def _weekday_mean(train: pd.Series, days: list[date]) -> np.ndarray:
    recent = train.tail(28)
    by_weekday = recent.groupby([d.weekday() for d in recent.index]).mean()
    overall = float(recent.mean()) if len(recent) else 0.0
    return np.array([float(by_weekday.get(d.weekday(), overall)) for d in days])


def forecast_sales(daily: pd.Series, start: date, horizon: int) -> DailyForecast:
    """``daily`` is complete days only, indexed by date, in paise."""
    errors: dict[str, list[float]] = {"ridge": [], "weekday_mean": []}
    for fold in range(FOLDS, 0, -1):
        cut = len(daily) - fold * FOLD_DAYS
        if cut < 42:
            continue
        train, test = daily.iloc[:cut], daily.iloc[cut : cut + FOLD_DAYS]
        actual = np.maximum(test.to_numpy(dtype=float), 1)
        for name, fit in (("ridge", _ridge), ("weekday_mean", _weekday_mean)):
            errors[name].extend(((fit(train, list(test.index)) - actual) / actual).tolist())
    mape = {n: float(np.mean(np.abs(e))) if e else 0.25 for n, e in errors.items()}
    best = min(mape, key=lambda n: mape[n])
    days = [start + timedelta(days=i) for i in range(horizon)]
    fit = _ridge if best == "ridge" else _weekday_mean
    mid = fit(daily, days) if len(daily) else np.zeros(horizon)
    sigma = float(np.std(errors[best])) if errors[best] else 0.25
    return DailyForecast(
        days=days,
        mid=mid,
        sigma=round(sigma, 4),
        model=best,
        mape=round(mape[best], 4),
        baseline_mape=round(mape["weekday_mean"], 4),
        history_days=len(daily),
    )


def everyday_expense(frame: pd.DataFrame, recurring_suppliers: set[str], today: date) -> int:
    """Average daily spend with no schedule: petty cash and one-off purchases, in paise.

    One-off spikes are capped at the 95th percentile so a single repair does not skew every day.
    """
    since = today - timedelta(days=90)
    mask = (frame["direction"] == "out") & (frame["day"] >= since) & (frame["day"] < today)
    loose = frame[
        mask
        & (
            (frame["kind"] == "expense")
            | (
                (frame["kind"] == "supplier_payment")
                & ~frame["supplier_id"].isin(recurring_suppliers)
            )
        )
    ]
    if loose.empty:
        return 0
    capped = loose["amount"].clip(upper=float(loose["amount"].quantile(0.95)))
    return int(capped.sum() / 90)
