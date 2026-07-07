/**
 * Bitget Spot API Service
 * Reference: https://www.bitget.com/api-doc/spot/market/Get-Tickers
 */

export interface BitgetTicker {
  symbol: string;
  lastPr: string;
  bidPr: string;
  askPr: string;
  bidSz: string;
  askSz: string;
  open24h: string;
  high24h: string;
  low24h: string;
  change24h: string;
  changeUtc24h: string;
  baseVolume: string;
  quoteVolume: string;
  usdtVolume: string;
  ts: string;
}

export interface BitgetKline {
  ts: string;
  open: string;
  high: string;
  low: string;
  close: string;
  baseVol: string;
  quoteVol: string;
}

const BASE_URL = 'https://api.bitget.com/api/v2/spot/market';

export const fetchTickers = async (): Promise<BitgetTicker[]> => {
  try {
    const response = await fetch(`${BASE_URL}/tickers`);
    const data = await response.json();
    if (data.code === '00000') {
      return data.data;
    }
    throw new Error(data.msg || 'Failed to fetch tickers');
  } catch (error) {
    console.error('Error fetching Bitget tickers:', error);
    return [];
  }
};

/**
 * Fetch klines for a specific symbol and timeframe
 * Timeframes: 1min, 5min, 15min, 30min, 1h, 4h, 12h, 1day, etc.
 */
export const fetchKlines = async (symbol: string, timeframe: string = '1h', limit: number = 100): Promise<BitgetKline[]> => {
  try {
    const response = await fetch(`${BASE_URL}/candles?symbol=${symbol}&granularity=${timeframe}&limit=${limit}`);
    const data = await response.json();
    if (data.code === '00000') {
      return data.data.map((item: string[]) => ({
        ts: item[0],
        open: item[1],
        high: item[2],
        low: item[3],
        close: item[4],
        baseVol: item[5],
        quoteVol: item[6]
      }));
    }
    throw new Error(data.msg || 'Failed to fetch candles');
  } catch (error) {
    console.error(`Error fetching klines for ${symbol}:`, error);
    return [];
  }
};

/**
 * Calculate volatility (standard deviation of log returns)
 */
export const calculateVolatility = (klines: BitgetKline[]): number => {
  if (klines.length < 2) return 0;
  
  const closes = klines.map(k => parseFloat(k.close));
  const returns = [];
  for (let i = 1; i < closes.length; i++) {
    returns.push(Math.log(closes[i] / closes[i - 1]));
  }
  
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / returns.length;
  return Math.sqrt(variance) * 100; // Return as percentage
};

export interface OrderBookLevel {
  price: string;
  size: string;
}

export interface BitgetOrderBook {
  asks: OrderBookLevel[];
  bids: OrderBookLevel[];
  ts: string;
}

/**
 * Fetch order book for a specific symbol
 */
export const fetchOrderBook = async (symbol: string, limit: number = 20): Promise<BitgetOrderBook | null> => {
  try {
    const response = await fetch(`${BASE_URL}/depth?symbol=${symbol}&limit=${limit}`);
    const data = await response.json();
    if (data.code === '00000') {
      return {
        asks: data.data.asks.map((item: string[]) => ({ price: item[0], size: item[1] })),
        bids: data.data.bids.map((item: string[]) => ({ price: item[0], size: item[1] })),
        ts: data.data.ts
      };
    }
    throw new Error(data.msg || 'Failed to fetch depth');
  } catch (error) {
    console.error(`Error fetching order book for ${symbol}:`, error);
    return null;
  }
};
