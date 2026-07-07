import { useState, useEffect, useMemo } from 'react';
import { 
  fetchTickers, 
  BitgetTicker, 
  calculateVolatility, 
  fetchKlines,
  fetchOrderBook,
  BitgetOrderBook
} from './services/bitgetService';
import { 
  Activity, 
  BarChart3, 
  Search, 
  Settings2, 
  ArrowUpRight, 
  ArrowDownRight, 
  RefreshCcw,
  Zap,
  Filter,
  DollarSign,
  TrendingUp,
  Clock,
  Layers,
  ChevronRight
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// Types for our enriched ticker data
interface EnrichedTicker extends BitgetTicker {
  volatilityScore?: number;
  isDeepScanning?: boolean;
}

export default function App() {
  const [tickers, setTickers] = useState<EnrichedTicker[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [minPrice, setMinPrice] = useState(0);
  const [maxPrice, setMaxPrice] = useState(1000000);
  const [minVolume, setMinVolume] = useState(0);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showSyncToast, setShowSyncToast] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [selectedTimeframe, setSelectedTimeframe] = useState('5min');
  const [rankingMetric, setRankingMetric] = useState<'volume' | 'volatility' | 'momentum' | 'change'>('momentum');
  const [momentumData, setMomentumData] = useState<Record<string, { change: number; volatility: number }>>({});
  const [isScanningMomentum, setIsScanningMomentum] = useState(false);
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [orderBook, setOrderBook] = useState<BitgetOrderBook | null>(null);

  // Load initial data
  const loadData = async (manual = false) => {
    if (manual) setIsRefreshing(true);
    const data = await fetchTickers();
    // Filter only USDT pairs for consistency
    const usdtPairs = data.filter(t => t.symbol.toUpperCase().endsWith('USDT'));
    setTickers(usdtPairs);
    setLastUpdated(new Date());
    
    if (manual) {
      setTimeout(() => {
        setIsRefreshing(false);
        setShowSyncToast(true);
        setTimeout(() => setShowSyncToast(false), 2000);
      }, 600);
    }
    setLoading(false);

    // Auto-trigger momentum scan for a mix of high volume and "potential" microcaps
    if (Object.keys(momentumData).length === 0 && usdtPairs.length > 0) {
      const topPairs = usdtPairs
        .sort((a, b) => parseFloat(b.usdtVolume) - parseFloat(a.usdtVolume))
        .slice(0, 8)
        .map(p => p.symbol);
      
      const microPairs = usdtPairs
        .filter(p => {
          const v = parseFloat(p.usdtVolume);
          return v > 50000 && v < 1000000;
        })
        .sort(() => 0.5 - Math.random()) // Random gems
        .slice(0, 7)
        .map(p => p.symbol);

      scanBulkMomentum([...topPairs, ...microPairs]);
    }
  };

  const handleManualRefresh = () => {
    loadData(true);
  };

  const resetFilters = () => {
    setSearchTerm('');
    setMinPrice(0);
    setMaxPrice(1000000);
    setMinVolume(0);
  };

  const scanMicrocaps = async () => {
    const gems = tickers
      .filter(t => {
        const v = parseFloat(t.usdtVolume);
        return v > 20000 && v < 500000;
      })
      .sort(() => 0.5 - Math.random())
      .slice(0, 15)
      .map(t => t.symbol);
    
    if (gems.length > 0) {
      await scanBulkMomentum(gems);
    }
  };

  const scanBulkMomentum = async (symbols: string[]) => {
    setIsScanningMomentum(true);
    const results: Record<string, { change: number; volatility: number }> = { ...momentumData };
    
    // Process in small chunks to avoid blocking
    for (const symbol of symbols) {
      try {
        const klines = await fetchKlines(symbol, '5min', 10);
        if (klines.length >= 2) {
          const latest = parseFloat(klines[0].close);
          const previous = parseFloat(klines[1].close);
          const change = ((latest - previous) / previous) * 100;
          const vol = calculateVolatility(klines);
          results[symbol] = { change, volatility: vol };
        }
      } catch (err) {
        console.error(`Momentum scan failed for ${symbol}`);
      }
    }
    
    setMomentumData(results);
    setIsScanningMomentum(false);
  };

  useEffect(() => {
    loadData();
    let interval: ReturnType<typeof setInterval>;
    if (autoRefresh) {
      interval = setInterval(loadData, 30000); // 30s refresh
    }
    return () => clearInterval(interval);
  }, [autoRefresh]);

  // Poll Order Book for selected symbol
  useEffect(() => {
    if (!selectedSymbol) {
      setOrderBook(null);
      return;
    }

    const loadOrderBook = async () => {
      const data = await fetchOrderBook(selectedSymbol, 15);
      setOrderBook(data);
    };

    loadOrderBook();
    const interval = setInterval(loadOrderBook, 2000); // 2s refresh for order book
    return () => clearInterval(interval);
  }, [selectedSymbol]);

  // Deep Scan Volatility for a specific symbol
  const deepScan = async (symbol: string) => {
    setTickers(prev => prev.map(t => t.symbol === symbol ? { ...t, isDeepScanning: true } : t));
    const klines = await fetchKlines(symbol, selectedTimeframe);
    const vol = calculateVolatility(klines);
    setTickers(prev => prev.map(t => t.symbol === symbol ? { ...t, volatilityScore: vol, isDeepScanning: false } : t));
    
    // Also update momentum if timeframes match
    if (selectedTimeframe === '5min' && klines.length >= 2) {
      const latest = parseFloat(klines[0].close);
      const previous = parseFloat(klines[1].close);
      setMomentumData(prev => ({
        ...prev,
        [symbol]: { change: ((latest - previous) / previous) * 100, volatility: vol }
      }));
    }
  };

  // Filtered and sorted tickers
  const filteredTickers = useMemo(() => {
    return tickers
      .filter(t => {
        const price = parseFloat(t.lastPr);
        const vol = parseFloat(t.usdtVolume);
        const matchesSearch = t.symbol.toLowerCase().includes(searchTerm.toLowerCase());
        const matchesPrice = price >= minPrice && price <= maxPrice;
        const matchesVolume = vol >= minVolume;
        return matchesSearch && matchesPrice && matchesVolume;
      })
      .sort((a, b) => {
        if (rankingMetric === 'momentum') {
          const mB = momentumData[b.symbol]?.volatility || 0;
          const mA = momentumData[a.symbol]?.volatility || 0;
          return mB - mA || Math.abs(parseFloat(b.change24h)) - Math.abs(parseFloat(a.change24h));
        }
        return Math.abs(parseFloat(b.change24h)) - Math.abs(parseFloat(a.change24h));
      });
  }, [tickers, searchTerm, minPrice, maxPrice, minVolume, momentumData, rankingMetric]);

  // Deep Scan all visible tickers (up to first 15 to avoid rate limits)
  const scanVisible = async () => {
    const toScan = filteredTickers.slice(0, 15);
    for (const ticker of toScan) {
      if (ticker.volatilityScore === undefined) {
        await deepScan(ticker.symbol);
      }
    }
  };

  const clearScans = () => {
    setTickers(prev => prev.map(t => ({ ...t, volatilityScore: undefined })));
    setMomentumData({});
  };

  const top10Rankings = useMemo(() => {
    if (rankingMetric === 'volume') {
      return [...tickers].sort((a, b) => parseFloat(b.usdtVolume) - parseFloat(a.usdtVolume)).slice(0, 10);
    } else if (rankingMetric === 'volatility') {
      return [...tickers]
        .filter(t => t.volatilityScore !== undefined)
        .sort((a, b) => (b.volatilityScore || 0) - (a.volatilityScore || 0))
        .slice(0, 10);
    } else if (rankingMetric === 'change') {
      return [...tickers]
        .sort((a, b) => parseFloat(b.change24h) - parseFloat(a.change24h))
        .slice(0, 10);
    } else {
      // Sort by 5min Activity (Momentum)
      return [...tickers]
        .filter(t => momentumData[t.symbol] !== undefined)
        .sort((a, b) => (momentumData[b.symbol].volatility) - (momentumData[a.symbol].volatility))
        .slice(0, 10);
    }
  }, [tickers, rankingMetric, momentumData]);

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-[#E0E0E0] font-sans selection:bg-[#F27D26] selection:text-black">
      {/* Background Grid Pattern */}
      <div className="fixed inset-0 pointer-events-none opacity-[0.03]" 
           style={{ backgroundImage: 'radial-gradient(#ffffff 1px, transparent 1px)', backgroundSize: '32px 32px' }} />
      
      {/* Header */}
      <header className="sticky top-0 z-50 border-b border-[#222] bg-[#0A1010]/80 backdrop-blur-md px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-[#F27D26] to-[#FF4E00] flex items-center justify-center shadow-lg shadow-[#FF4E00]/20">
            <Zap className="text-black fill-current" size={24} />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white uppercase italic font-serif">Bitget <span className="text-[#F27D26]">Vortex</span></h1>
            <p className="text-[10px] uppercase tracking-widest text-[#666] font-mono leading-none">Spot Volatility Screener</p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <AnimatePresence>
            {showSyncToast && (
              <motion.div 
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                className="bg-green-500/10 border border-green-500/50 text-green-500 text-[10px] font-bold px-3 py-1.5 rounded-full uppercase tracking-wider flex items-center gap-2"
              >
                <RefreshCcw size={10} />
                Synced
              </motion.div>
            )}
          </AnimatePresence>
          <div className="hidden md:flex items-center gap-2 bg-[#1A1A1A] border border-[#333] rounded-full px-4 py-1.5 font-mono text-[11px] text-[#888]">
            <Clock size={12} className="text-[#F27D26]" />
            Last Synced: {lastUpdated.toLocaleTimeString()}
          </div>
          <button 
            onClick={() => loadData(true)}
            disabled={isRefreshing}
            className={`p-2 hover:bg-[#333] rounded-full transition-all text-[#F27D26] active:scale-90 ${isRefreshing ? 'opacity-50' : ''}`}
          >
            <RefreshCcw size={20} className={loading || isRefreshing ? 'animate-spin' : ''} />
          </button>
        </div>
      </header>

      <main className="p-6 grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-6 max-w-[1600px] mx-auto">
        {/* Controls Panel */}
        <aside className="space-y-6">
          <section className="bg-[#111] border border-[#222] rounded-xl p-5 space-y-6 shadow-2xl">
            <div className="flex items-center gap-2 pb-2 border-b border-[#222]">
              <Filter size={16} className="text-[#F27D26]" />
              <h2 className="text-xs uppercase tracking-widest font-bold text-[#888]">Market Filters</h2>
            </div>

            {/* Search */}
            <div className="space-y-2">
              <label className="text-[10px] uppercase font-mono text-[#555]">Search Symbol</label>
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#444]" />
                <input 
                  type="text" 
                  placeholder="BTC, ETH..." 
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full bg-black border border-[#222] rounded-lg py-2.5 pl-10 pr-4 text-sm focus:border-[#F27D26] focus:ring-1 focus:ring-[#F27D26] outline-none transition-all placeholder:text-[#333]"
                />
              </div>
            </div>

            {/* Price Range */}
            <div className="space-y-3">
              <label className="text-[10px] uppercase font-mono text-[#555]">Price Range (USDT)</label>
              <div className="grid grid-cols-2 gap-2">
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] text-[#444]">$</span>
                  <input 
                    type="number" 
                    placeholder="Min"
                    value={minPrice}
                    onChange={(e) => setMinPrice(Number(e.target.value))}
                    className="w-full bg-black border border-[#222] rounded-lg py-1.5 pl-7 text-xs font-mono outline-none"
                  />
                </div>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] text-[#444]">$</span>
                  <input 
                    type="number" 
                    placeholder="Max"
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(Number(e.target.value))}
                    className="w-full bg-black border border-[#222] rounded-lg py-1.5 pl-7 text-xs font-mono outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Volume */}
            <div className="space-y-2">
              <label className="text-[10px] uppercase font-mono text-[#555]">Min 24h Volume ($)</label>
              <input 
                type="range" 
                min="0" 
                max="5000000" 
                step="10000"
                value={minVolume}
                onChange={(e) => setMinVolume(Number(e.target.value))}
                className="w-full accent-[#F27D26] h-1.5 bg-[#222] rounded-lg appearance-none cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono text-[#666]">
                <span>$0</span>
                <span className="text-[#F27D26] font-bold">${(minVolume / 1000).toFixed(0)}k+</span>
                <span>$5M+</span>
              </div>
            </div>

            {/* Timeframe for Deep Scan */}
            <div className="space-y-4 pt-4 border-t border-[#222]">
              <div className="flex items-center justify-between">
                <label className="text-[10px] uppercase font-mono text-[#555]">Scan Interval</label>
                <div className="flex gap-1 p-1 bg-black border border-[#222] rounded-lg">
                  {['15min', '1h', '4h'].map((tf) => (
                    <button
                      key={tf}
                      onClick={() => setSelectedTimeframe(tf)}
                      className={`px-3 py-1 text-[9px] rounded font-mono transition-all ${
                        selectedTimeframe === tf 
                        ? 'bg-[#F27D26] text-black font-bold shadow-sm' 
                        : 'text-[#555] hover:text-[#888]'
                      }`}
                    >
                      {tf.replace('min', 'm')}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between">
                <label className="text-[10px] uppercase font-mono text-[#555]">Live Feed</label>
                <button 
                  onClick={() => setAutoRefresh(!autoRefresh)}
                  className={`w-10 h-5 rounded-full relative transition-colors ${autoRefresh ? 'bg-[#F27D26]/30' : 'bg-[#222]'}`}
                >
                  <div className={`absolute top-1 w-3 h-3 rounded-full transition-all ${autoRefresh ? 'right-1 bg-[#F27D26] shadow-[0_0_8px_#F27D26]' : 'left-1 bg-[#444]'}`} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button 
                onClick={scanVisible}
                className="col-span-2 py-3 bg-[#F27D26] hover:bg-[#FF4E00] text-black font-bold rounded-lg text-xs uppercase tracking-widest flex items-center justify-center gap-2 transition-all active:scale-95"
              >
                <Zap size={14} fill="currentColor" />
                V-Scan Visible
              </button>
              <button 
                onClick={scanMicrocaps}
                disabled={isScanningMomentum}
                className="col-span-1 py-2 bg-[#1A1A1A] hover:bg-[#333] border border-[#333] text-[#F27D26] font-bold rounded-lg text-[9px] uppercase tracking-widest flex items-center justify-center gap-1.5 transition-all disabled:opacity-50"
              >
                {isScanningMomentum ? <RefreshCcw size={12} className="animate-spin" /> : <TrendingUp size={12} />}
                {isScanningMomentum ? 'Scanning' : 'Micro-Scan'}
              </button>
              <button 
                onClick={clearScans}
                className="col-span-1 py-2 border border-[#333] hover:border-[#444] text-[#888] font-bold rounded-lg text-[9px] uppercase tracking-widest transition-all"
              >
                Clear
              </button>
            </div>
          </section>

          {/* Market Sentiment Stats */}
          <section className="bg-[#111] border border-[#222] rounded-xl p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-[#222] pb-2">
               <span className="text-[10px] uppercase font-mono text-[#555]">Market Summary</span>
               <div className="flex items-center gap-2">
                 {(searchTerm || minVolume > 0 || minPrice > 0) && (
                   <button 
                    onClick={resetFilters}
                    className="text-[9px] text-[#F27D26] hover:underline uppercase font-bold"
                   >
                     Reset
                   </button>
                 )}
                 <Activity size={12} className="text-[#F27D26]" />
               </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <span className="text-[9px] uppercase tracking-wider text-[#555] font-mono italic">USDT Pairs</span>
                <p className="text-xl font-bold font-mono text-white">
                  {filteredTickers.length} 
                  <span className="text-[10px] text-[#444] font-normal ml-1">/ {tickers.length}</span>
                </p>
              </div>
              <div className="space-y-1">
                <span className="text-[9px] uppercase tracking-wider text-[#555] font-mono italic">Top Mover</span>
                <p className="text-lg font-bold font-mono text-green-500 truncate">
                  {filteredTickers[0]?.symbol.replace('USDT', '') || tickers[0]?.symbol.replace('USDT', '')}
                </p>
              </div>
            </div>
          </section>

          {/* Order Book Panel */}
          <AnimatePresence>
            {selectedSymbol && (
              <motion.section 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="bg-[#111] border border-[#222] rounded-xl overflow-hidden shadow-2xl"
              >
                <div className="bg-[#161616] px-4 py-3 border-b border-[#222] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Layers size={14} className="text-[#F27D26]" />
                    <h2 className="text-[10px] uppercase tracking-widest font-bold text-[#888]">Live Depths: {selectedSymbol.replace('USDT', '')}</h2>
                  </div>
                  <button 
                    onClick={() => setSelectedSymbol(null)}
                    className="text-[#444] hover:text-[#666] text-[10px] uppercase font-bold"
                  >
                    Close
                  </button>
                </div>
                
                <div className="p-4 space-y-2">
                  {!orderBook ? (
                    <div className="py-8 flex flex-col items-center justify-center opacity-30 text-[#444]">
                      <RefreshCcw size={20} className="animate-spin mb-2" />
                      <p className="text-[9px] uppercase font-mono">Syncing Order Book...</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-4">
                      {/* ASKS */}
                      <div className="space-y-0.5">
                        <div className="flex justify-between text-[8px] uppercase text-[#444] mb-1 font-mono">
                          <span>Price</span>
                          <span>Size</span>
                        </div>
                        {[...orderBook.asks].reverse().map((level, i) => (
                          <div key={`ask-${i}`} className="flex justify-between text-[10px] font-mono group relative h-4 items-center">
                            <div className="absolute inset-0 bg-red-500/5 origin-right" style={{ width: `${Math.min(parseFloat(level.size) * 10, 100)}%` }} />
                            <span className="text-red-500/80 z-10">{parseFloat(level.price).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                            <span className="text-[#666] z-10">{parseFloat(level.size).toFixed(3)}</span>
                          </div>
                        ))}
                      </div>

                      {/* BIDS */}
                      <div className="space-y-0.5">
                        <div className="flex justify-between text-[8px] uppercase text-[#444] mb-1 font-mono">
                          <span>Price</span>
                          <span>Size</span>
                        </div>
                        {orderBook.bids.map((level, i) => (
                          <div key={`bid-${i}`} className="flex justify-between text-[10px] font-mono group relative h-4 items-center">
                            <div className="absolute inset-0 bg-green-500/5 origin-left" style={{ width: `${Math.min(parseFloat(level.size) * 10, 100)}%` }} />
                            <span className="text-green-500/80 z-10">{parseFloat(level.price).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                            <span className="text-[#666] z-10">{parseFloat(level.size).toFixed(3)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </motion.section>
            )}
          </AnimatePresence>

          {/* Top 10 Rankings */}
          <section className="bg-[#111] border border-[#222] rounded-xl p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase font-mono text-[#555]">
                {rankingMetric === 'change' ? 'Top 10 Gainers' : 'Top 10 Rankings'}
              </span>
              <div className="flex bg-black p-0.5 rounded-md border border-[#222]">
                <button 
                  onClick={() => setRankingMetric('momentum')}
                  className={`p-1 rounded transition-all ${rankingMetric === 'momentum' ? 'bg-[#F27D26] text-black shadow-sm' : 'text-[#444] hover:text-[#666]'}`}
                  title="Sort by 5min Activity"
                >
                  <Zap size={10} fill={rankingMetric === 'momentum' ? 'currentColor' : 'none'} />
                </button>
                <button 
                  onClick={() => setRankingMetric('volume')}
                  className={`p-1 rounded transition-all ${rankingMetric === 'volume' ? 'bg-[#F27D26] text-black shadow-sm' : 'text-[#444] hover:text-[#666]'}`}
                  title="Sort by Volume"
                >
                  <BarChart3 size={10} />
                </button>
                <button 
                  onClick={() => setRankingMetric('change')}
                  className={`p-1 rounded transition-all ${rankingMetric === 'change' ? 'bg-[#F27D26] text-black shadow-sm' : 'text-[#444] hover:text-[#666]'}`}
                  title="Sort by 24h Change"
                >
                  <ArrowUpRight size={10} />
                </button>
                <button 
                  onClick={() => setRankingMetric('volatility')}
                  className={`p-1 rounded transition-all ${rankingMetric === 'volatility' ? 'bg-[#F27D26] text-black shadow-sm' : 'text-[#444] hover:text-[#666]'}`}
                  title="Sort by Custom Scan"
                >
                  <TrendingUp size={10} />
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {top10Rankings.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-6 opacity-30 text-center">
                   <Activity size={16} className="mb-2" />
                   <p className="text-[9px] uppercase font-mono tracking-tighter">No Active Nodes Found</p>
                </div>
              ) : (
                top10Rankings.map((ticker, i) => (
                  <div key={ticker.symbol} className="flex items-center justify-between group cursor-pointer" onClick={() => setSearchTerm(ticker.symbol.replace('USDT', ''))}>
                    <div className="flex items-center gap-2">
                      <span className="text-[9px] font-mono text-[#333] w-3">{i + 1}.</span>
                      <span className="text-xs font-bold text-[#888] group-hover:text-[#F27D26] transition-colors uppercase">{ticker.symbol.replace('USDT', '')}</span>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] font-mono text-[#E0E0E0] leading-none">
                        {rankingMetric === 'momentum' 
                          ? `${momentumData[ticker.symbol]?.volatility.toFixed(2)}%`
                          : rankingMetric === 'volume'
                            ? `$${(parseFloat(ticker.usdtVolume) / 1000000).toFixed(1)}M`
                            : rankingMetric === 'change'
                              ? `${(parseFloat(ticker.change24h) * 100).toFixed(2)}%`
                              : `${ticker.volatilityScore?.toFixed(2)}%`
                        }
                      </p>
                      {rankingMetric === 'momentum' && momentumData[ticker.symbol] && (
                        <p className={`text-[8px] font-mono ${momentumData[ticker.symbol].change >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                          {momentumData[ticker.symbol].change >= 0 ? '▲' : '▼'}{Math.abs(momentumData[ticker.symbol].change).toFixed(2)}%
                        </p>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </aside>

        {/* Assets Table */}
        <div className="bg-[#111] border border-[#222] rounded-xl overflow-hidden flex flex-col shadow-2xl relative">
          <div className="grid grid-cols-[1.5fr_1fr_1fr_1.2fr_1fr_140px] px-6 py-3 bg-[#161616] border-b border-[#222] text-[10px] uppercase tracking-widest font-mono text-[#555]">
            <div className="flex items-center gap-1">Asset <BarChart3 size={10} /></div>
            <div className="text-right">Price</div>
            <div className="text-right">24h Change</div>
            <div className="text-right">24h Vol (USDT)</div>
            <div className="text-right">24h Range</div>
            <div className="text-right pr-4">Volatility Scan</div>
          </div>

          <div className="flex-1 overflow-y-auto max-h-[calc(100vh-220px)] scrollbar-thin scrollbar-thumb-[#333]">
            {loading && tickers.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-96 space-y-4 opacity-50">
                <RefreshCcw className="animate-spin text-[#F27D26]" size={32} />
                <p className="font-mono text-xs uppercase tracking-widest font-bold">Inbound Data Steam...</p>
              </div>
            ) : filteredTickers.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-96 text-[#444] space-y-4">
                <Filter size={48} className="opacity-20 translate-y-2 text-[#F27D26]" />
                <div className="text-center">
                  <p className="font-mono text-xs uppercase tracking-[0.3em]">Grid Nullified</p>
                  <p className="text-[10px] uppercase mt-1 opacity-50">Filter parameters too restrictive</p>
                </div>
                <button 
                  onClick={resetFilters}
                  className="px-6 py-2 bg-[#1A1A1A] border border-[#333] hover:border-[#F27D26] text-[#F27D26] rounded-lg text-[10px] uppercase font-bold transition-all"
                >
                  Reset All Filters
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#1A1A1A]">
                {filteredTickers.map((ticker) => {
                  const symbol = ticker.symbol.replace('USDT', '');
                  const isPositive = parseFloat(ticker.change24h) >= 0;
                  const range = ((parseFloat(ticker.high24h) - parseFloat(ticker.low24h)) / parseFloat(ticker.low24h)) * 100;
                  
                  return (
                    <motion.div 
                      key={ticker.symbol}
                      layout="position"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      onClick={() => setSelectedSymbol(ticker.symbol)}
                      className={`group grid grid-cols-[1.5fr_1fr_1fr_1.2fr_1fr_140px] px-6 py-4 hover:bg-[#151515] transition-all cursor-crosshair border-l-2 ${
                        selectedSymbol === ticker.symbol ? 'border-l-[#F27D26] bg-[#151515]' : 'border-l-transparent hover:border-l-[#F27D26]/50'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded bg-[#1A1A1A] border border-[#333] group-hover:border-[#F27D26] flex items-center justify-center font-bold text-xs text-[#F27D26] transition-all">
                          {symbol.charAt(0)}
                        </div>
                        <div>
                          <p className="font-extrabold text-[14px] text-white tracking-tight">{symbol}</p>
                          <p className="text-[10px] text-[#444] font-mono leading-none flex items-center gap-1 uppercase tracking-tighter">
                            Spot <span className="w-1 h-1 rounded-full bg-[#333]" /> USDT
                          </p>
                        </div>
                      </div>

                      <div className="text-right font-mono text-[13px] self-center">
                        <span className="text-[#444] mr-1">$</span>{parseFloat(ticker.lastPr).toLocaleString()}
                        {momentumData[ticker.symbol] && (
                          <motion.div 
                            initial={{ opacity: 0, x: 5 }} 
                            animate={{ opacity: 1, x: 0 }}
                            className={`text-[9px] font-bold ${momentumData[ticker.symbol].change >= 0 ? 'text-green-500' : 'text-red-500'}`}
                          >
                            {momentumData[ticker.symbol].change >= 0 ? '+' : ''}{momentumData[ticker.symbol].change.toFixed(2)}% (5min)
                          </motion.div>
                        )}
                      </div>

                      <div className={`text-right font-mono text-[13px] self-center font-bold flex items-center justify-end gap-1 ${isPositive ? 'text-green-500' : 'text-red-500'}`}>
                        {isPositive ? '+' : ''}{(parseFloat(ticker.change24h) * 100).toFixed(2)}%
                      </div>

                      <div className="text-right font-mono text-[13px] self-center text-[#888]">
                        {(parseFloat(ticker.usdtVolume) / 1000000).toFixed(2)}M
                      </div>

                      <div className={`text-right font-mono text-[13px] self-center ${
                        range > 10 ? 'text-orange-400 font-bold' : 'text-[#666]'
                      }`}>
                        {range.toFixed(2)}%
                      </div>

                      <div className="flex justify-end items-center gap-2 pr-4">
                        {ticker.volatilityScore !== undefined ? (
                          <div className={`text-[10px] font-bold px-3 py-1.5 rounded-full bg-black border flex items-center gap-2 ${
                            ticker.volatilityScore > 2 ? 'border-orange-500 text-orange-500 shadow-[0_0_10px_rgba(249,115,22,0.3)]' : 'border-[#333] text-[#888]'
                          }`}>
                            <span className="opacity-50 text-[8px] uppercase tracking-tighter">SD</span>
                            {ticker.volatilityScore.toFixed(3)}%
                          </div>
                        ) : (
                          <button 
                            onClick={() => deepScan(ticker.symbol)}
                            disabled={ticker.isDeepScanning}
                            className="bg-[#1A1A1A] hover:bg-[#F27D26] hover:text-black border border-[#333] px-3 py-1.5 rounded-lg text-[#555] transition-all disabled:opacity-50 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider"
                          >
                            {ticker.isDeepScanning ? (
                              <RefreshCcw size={12} className="animate-spin text-orange-500" />
                            ) : (
                              <>
                                <Zap size={11} fill="currentColor" />
                                Scan
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </div>

          <footer className="px-6 py-2.5 bg-[#0D0D0D] border-t border-[#222] flex justify-between items-center text-[9px] font-mono text-[#333] uppercase tracking-[0.3em]">
            <div className="flex gap-6">
              <span className="flex items-center gap-1.5"><div className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" /> Network: Connected</span>
              <span className="flex items-center gap-1.5 italic">Session: Secure</span>
            </div>
            <div className="flex items-center gap-3">
              <span>{lastUpdated.toDateString()}</span>
              <span>/</span>
              <span className="text-[#555]">Vortex Screener v1.0.4</span>
            </div>
          </footer>
        </div>
      </main>
    </div>
  );
}
