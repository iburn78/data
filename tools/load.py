#%% 
from pathlib import Path
from datetime import datetime
from functools import lru_cache
import os
import pandas as pd

PROJECTS_DIR = Path(__file__).parent.parent.parent
DATA_DIR = PROJECTS_DIR / 'data'
MARKET_DIR = DATA_DIR / 'market'
os.makedirs(MARKET_DIR, exist_ok=True)
df_krx_path = MARKET_DIR / 'df_krx.feather'
fr_main_db_path = MARKET_DIR / 'financial_reports_main.parquet'
kospi_path = MARKET_DIR / 'kospi.feather'
kosdaq_path = MARKET_DIR / 'kosdaq.feather'
kospi200_path = MARKET_DIR / 'kospi200.feather'
prices_path = MARKET_DIR / 'price_db.feather'
volumes_path = MARKET_DIR / 'volume_db.feather'

df_krx = pd.read_feather(df_krx_path)

def get_df_krx():
    return pd.read_feather(df_krx_path)

def get_fr_main_db():
    return pd.read_parquet(fr_main_db_path)

def get_market_index(name = None):
    index_dict = {
        'KOSPI': kospi_path,
        'KOSDAQ': kosdaq_path,
        'KOSPI200': kospi200_path,
    }
    if name is None:
        return [pd.read_feather(index_dict[k]) for k in index_dict.keys()]
    if name not in index_dict.keys(): 
        raise ValueError(f'Check index name: {name}')
    return pd.read_feather(index_dict[name])

def get_prices():
    return pd.read_feather(prices_path)

def get_volumes():
    return pd.read_feather(volumes_path)

@lru_cache(maxsize=1)
def load_foreign_holding_data():
    """Load the latest FH snapshot once per process; never generate missing data."""
    snapshots = {}
    for path in MARKET_DIR.glob("fh_*.feather"):
        timestamp = path.name[len("fh_"):-len(".feather")]
        try:
            datetime.strptime(timestamp, "%Y-%m-%d_%H%M")
        except ValueError:
            continue
        snapshots[timestamp] = path
    if not snapshots:
        return pd.DataFrame(dtype=float), None

    timestamp = max(snapshots)
    try:
        fh_df = pd.read_feather(snapshots[timestamp]).set_index("Date")
    except (OSError, EOFError, ValueError):
        return pd.DataFrame(dtype=float), None

    fh_df.index = pd.to_datetime(fh_df.index, errors="coerce")
    fh_df.columns = fh_df.columns.map(str)
    fh_df.sort_index(inplace=True)
    return fh_df, timestamp.replace("_", " ")

def get_name(code): 
    return str(df_krx.loc[code,'Name'])

# Also returns the exact name.
def get_code_from_name(name: str):
    # Exact match
    exact = df_krx[df_krx["Name"].eq(name)]
    if len(exact) == 1:
        return exact.index[0], name

    # Partial match
    filtered = df_krx[df_krx["Name"].str.contains(name, na=False)]
    if len(filtered) == 1:
        return filtered.index[0], filtered['Name'].iat[0] 

    return None, None
