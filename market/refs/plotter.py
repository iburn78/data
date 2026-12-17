from pathlib import Path

import matplotlib.dates as mdates
import matplotlib.pyplot as plt
import pandas as pd


REFS_DIR = Path(__file__).resolve().parent
START_DATE = pd.Timestamp("1985-01-01")


def read_series(filename: str, value_column: str) -> pd.Series:
    data = pd.read_csv(REFS_DIR / filename, parse_dates=["observation_date"])
    series = pd.to_numeric(data[value_column], errors="coerce")
    series.index = data["observation_date"]
    series = series.loc[series.index >= START_DATE].dropna().sort_index()
    if series.empty:
        raise ValueError(f"No usable observations from {START_DATE.date()} in {filename}")
    return series


def save_plot(series_by_label: dict[str, pd.Series], output_name: str, title: str, ylabel: str) -> str:
    end_date = max(series.index.max() for series in series_by_label.values())
    fig, ax = plt.subplots(figsize=(12, 5.5), constrained_layout=True)
    colors = ("#245b8f", "#d1664d")
    for (label, series), color in zip(series_by_label.items(), colors):
        ax.plot(series.index, series.values, color=color, linewidth=1.25, label=label)
    ax.set_xlim(START_DATE, end_date)
    ax.set_title(f"{title} ({START_DATE:%Y-%m-%d} - {end_date:%Y-%m-%d})")
    ax.set_ylabel(ylabel)
    ax.set_xlabel("")
    ax.grid(True, color="#dfe5eb", linewidth=0.7)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.xaxis.set_major_locator(mdates.YearLocator(5))
    ax.xaxis.set_major_formatter(mdates.DateFormatter("%Y"))
    if len(series_by_label) > 1:
        ax.legend(loc="best", frameon=False)
    fig.savefig(REFS_DIR / output_name, dpi=160, facecolor="white")
    plt.close(fig)
    return end_date.strftime("%Y-%m-%d")


def main() -> None:
    treasury_series = {
        "10Y": read_series("DGS10.csv", "DGS10"),
        "30Y": read_series("DGS30.csv", "DGS30"),
    }
    plots = (
        (treasury_series, "US_Treasury_rates.png", "US Treasury Rates", "Yield (%)"),
        ({"KOR/USD": read_series("DEXKOUS.csv", "DEXKOUS")}, "KOR_USD_exchange.png", "KOR/USD Exchange Rate", "KRW per USD"),
    )
    for series_by_label, output, title, ylabel in plots:
        end_date = save_plot(series_by_label, output, title, ylabel)
        print(f"Saved {output}: {START_DATE:%Y-%m-%d} - {end_date}")


if __name__ == "__main__":
    main()
